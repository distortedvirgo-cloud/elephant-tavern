// Only the badge and an already chosen voice effect may stand in for these words.
const said = /^(?:сказал[ао]?|говорит|произн[её]с(?:ла|ло)?|said|says)$/iu;
const whisper = /^(?:(?:про)?шептал[ао]?|шепнул[ао]?|шепчет|whispers|whispered)$/iu;
const shout = /^(?:(?:за|вы|про)?крикнул[ао]?|(?:за)?кричал[ао]?|кричит|shouts|shouted|yells|yelled)$/iu;
const anonymous = /^(?:он|она|оно|они|я|ты|вы|мы|кто-то|голос|рассказчик|система|неизвестн(?:ая|ый)|he|she|they|it|i|you|we|someone|voice|narrator|system|unknown|ooc)$/iu;

function redundant(tag, speaker, fx, englishOnly) {
    const verb = tag.startsWith(speaker + ' ') ? tag.slice(speaker.length + 1)
        : tag.endsWith(' ' + speaker) ? tag.slice(0, -speaker.length - 1) : '';
    if (englishOnly && !/^[a-z]/i.test(verb)) return false;
    return said.test(verb) || (fx === 'whisper' && whisper.test(verb)) || (fx === 'shout' && shout.test(verb));
}

const pairs = { '«': '»', '“': '”', '„': '“', '"': '"' };

function simpleSpeech(line) {
    // The full stop in «Да». belongs to the displayed sentence. A comma in
    // “Yes,” she said. cannot become a full stop by slicing the source.
    const close = pairs[line[0]];
    let body;
    if (close && line.endsWith(close + '.')) {
        body = line.slice(1, -2) + '.';
    } else if (close && line.endsWith(close)) {
        body = line.slice(1, -1);
    } else if (/^[—–]\s/u.test(line)) {
        body = line.slice(1).trimStart();
    } else return false;

    // One sentence only. Exclude nested quotations, asides, vocatives and
    // another dialogue turn. Apostrophes inside words are contractions.
    const sentence = body.replace(/(?:[!?]{1,3}|\.{3}|[.…])$/u, '');
    if (sentence === body || !/\p{L}/u.test(sentence)) return false;
    if (/[«»“”„"‘—–,;:.!?…*_[\](){}<>]|(?<!\p{L})['’]|['’](?!\p{L})/u.test(sentence)) return false;
    return !/\s\p{Lu}\p{Ll}/u.test(sentence);
}

/** UTF-16 offsets of a complete spoken line to keep in a display clone, or null. */
export function trimAttribution(text, speaker, fx = '') {
    if (typeof text !== 'string' || typeof speaker !== 'string' || text.length > 2500) return null;
    if (!/^\p{L}[\p{L}\p{M}'’ -]{0,47}$/u.test(speaker) || speaker !== speaker.trim() || anonymous.test(speaker)) return null;
    const line = text.trim();
    if (/[\r\n\u2028\u2029]/u.test(line)) return null;
    const offset = text.length - text.trimStart().length;

    const before = /^([^:,]{1,72})([:,])\s+(.+)$/u.exec(line);
    if (before && redundant(before[1], speaker, fx, before[2] === ',') && simpleSpeech(before[3])) {
        const end = offset + line.length;
        return { start: end - before[3].length, end };
    }

    const after = /^(.+)(?:\s+([—–])\s+|(?<=["”])\s+)([\p{L}\p{M}'’ -]{1,72})\.$/u.exec(line);
    if (!after || !redundant(after[3], speaker, fx, !after[2]) || !simpleSpeech(after[1])) return null;
    return { start: offset, end: offset + after[1].length };
}
