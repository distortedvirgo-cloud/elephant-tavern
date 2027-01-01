// Rules and deterministic checks for incoming story translations only.
import { LANGUAGE_SPAN, cleanTranslation, keepSpeechColours, speechColours, hashText } from './translate.js';
import { visibleText } from '../stage/visible.js';

const ooc = /(?:^|\n)\s*(?:\(\(|[([]?\s*(?:ooc|вне роли)\s*(?:[\])]|[:：\-–—]))/iu;
const documentText = /<!--\s*VTK_START\b|<(?:div|details|table|blockquote|pre|code|script|style|article|form)\b|^\s*(?:```|>|\|.+\||[-+*]\s+|\d+[.)]\s+|(?:letter|notice|sms|email|memo|письмо|записка|объявление|смс)\s*[:：])/imu;

export function oocExchange(text, previous) {
    if (ooc.test(visibleText(text))) return true;
    if (!previous?.is_user) return false;
    const saved = previous.extra?.em_tr;
    const original = !saved ? previous.extra?.display_text : saved.src === hashText(previous.mes) ? saved.text : '';
    return ooc.test(visibleText(previous.mes)) || ooc.test(visibleText(original));
}

export function isStory(text, previous) {
    return !oocExchange(text, previous) && !documentText.test(text);
}

// One pass protects the outermost span (including nested markup) and literal
// placeholder-like text. Moving an omitted actor comment to the end would
// silently assign dialogue to the wrong character.
const protectedBlocks = [
    /```[\s\S]*?```|`[^`\n]+`/,
    /<(?<kind>style|script|code)\b[^>]*>[\s\S]*?<\/\k<kind>\s*>/,
    LANGUAGE_SPAN,
    /<!--[\s\S]*?-->/,
    /\[[ \t]*🕐[^\]\n]*\]/,
    /\{\{[^{}\n]+\}\}|⟦\d+⟧/,
];
const vtk = /<!--\s*VTK_START\s*-->[\s\S]*?<!--\s*VTK_END\s*-->/;
const maskPattern = patterns => new RegExp(patterns.map(re => re.source).join('|'), 'giu');
const onlyBlocks = maskPattern(protectedBlocks);
const withVisuals = maskPattern([vtk, ...protectedBlocks]);
const draft = /<(?<draft>think|thinking|reasoning|analysis|scratchpad)\b[^>]*>[^]*?(?:<\/\k<draft>\s*>|$)/;
const narrativeBlocks = maskPattern([...protectedBlocks, draft]);
const draftStart = /<(?:think|thinking|reasoning|analysis|scratchpad)\b/iu;
// Unlike plain-text context, the displayed reply must retain actor comments,
// timing markers and literal examples. Skip drafts outside protected blocks.
export function narration(text) {
    const raw = String(text ?? '');
    if (!draftStart.test(raw)) return raw;
    return raw.replace(narrativeBlocks, (block, ...args) => args.at(-1).draft ? '' : block);
}

const token = /⟦(\d+)⟧/g;
const tag = /<\/?[a-z][^>]*>/gi;
const letters = text => text.replace(tag, '').replace(token, '');

export function maskDisplay(text, maskVtk) {
    const parts = [];
    const masked = text.replace(maskVtk ? withVisuals : onlyBlocks, part => '⟦' + (parts.push(part) - 1) + '⟧');
    return { masked, parts, translatable: /\p{L}/u.test(letters(masked)) };
}

// Compare the values rather than punctuation. Digits remain required for
// multi-digit codes. Small numbers and ordinals may be spelled out in prose.
const smallNumbers = [
    /^(?:ноль|нуль|нуля)$/, /^(?:один|одна|одно|одну|одного|одной|одним|одном)$/,
    /^(?:два|две|двух|двум|двумя)$/, /^(?:три|трех|трем|тремя)$/, /^(?:четыре|четырех|четырем|четырьмя)$/,
    /^пят[ьи]$/, /^шест[ьи]$/, /^сем[ьи]$/, /^вос[еь]м[ьи]$/, /^девят[ьи]$/,
];
const ordinalStems = ['нулев', 'перв', 'втор', 'трет', 'четверт', 'пят', 'шест', 'седьм', 'восьм', 'девят'];

function wordNumber(word) {
    const normalized = word.toLowerCase().replaceAll('ё', 'е');
    const stem = normalized.replace(/(?:ый|ий|ой|ая|ое|ые|ую|ого|ому|ом|ым|ых|ыми|ья|ье|ью|ьи|ьей|ьего|ьем)$/, '');
    const n = stem === normalized ? -1 : ordinalStems.indexOf(stem);
    const index = n >= 0 ? n : smallNumbers.findIndex(pattern => pattern.test(normalized));
    return index < 0 ? null : String(index);
}

function numberText(value) {
    const decimal = value.replace(',', '.');
    const time = decimal.match(/^([01]?\d|2[0-3])[.:]([0-5]\d)$/);
    return time ? Number(time[1]) + ':' + time[2] : decimal;
}

function consistentNumbers(source, translated) {
    const normalize = text => text.replaceAll('−', '-').replace(/(?<=\d)-(?=\d)/g, ' ');
    const digits = /[+-]?\d+(?:[.:,]\d+)*/g;
    const from = (normalize(source).match(digits) || []).map(numberText);
    const target = normalize(translated);
    const to = (target.match(digits) || []).map(numberText);
    if (from.length === to.length) return from.every((n, i) => n === to[i]);
    if (to.length > from.length) return false;
    let missing = from.length - to.length;
    let i = 0;
    for (const word of target.match(/[+-]?\d+(?:[.:,]\d+)*|[а-яё]+/giu) || []) {
        if (/\d/.test(word)) {
            if (numberText(word) !== from[i++]) return false;
        } else if (missing && wordNumber(word) === from[i]) {
            missing--;
            i++;
        }
    }
    return !missing;
}

const tagName = value => value?.match(/^<\/?[\w:-]+/)?.[0].toLowerCase();
const boundaryNote = /^(?:<!--\s*(?:actor\b|voice\b|elapsed:|FORESHADOW\s*:|VTK_(?:START|END)\s*-->$)|\[\s*🕐)/iu;
const metadata = (edge, parts) => [...edge.matchAll(token)].every(([, i]) => boundaryNote.test(parts[i]));
const leadingTokens = /^(?:⟦\d+⟧\s*)+/;

function actorLines(text, parts) {
    return text.replace(token, (_, i) => /^<!--\s*actor\b/i.test(parts[i]) ? '\n' : '').split('\n');
}

const dash = /^(?:[—–]|-\s)\s*\S/u;
const quoted = /^(?:"[^"]+"|“[^”]+”|«[^»]+»|„[^“”]+[“”]|‘[^’]+’|'[^']+'|「[^」]+」|『[^』]+』)$/u;
const fullFont = /^(<font\b[^>]*>)([^<>]+)(<\/font>)$/i;
const trailingTokens = /(?:\s*⟦\d+⟧)+$/;

// A single outer wrapper has an unambiguous position. Never guess where
// a missing marker belongs in a mix of speech and narration.
function restoreWrapper(original, translated) {
    const body = line => line.replace(leadingTokens, '').replace(trailingTokens, '').trim();
    const source = body(original);
    const current = body(translated);
    if (!current) return translated;
    const start = translated.match(leadingTokens)?.[0].length ?? 0;
    const replaceBody = text => translated.slice(0, start) + text + translated.slice(start + current.length);
    const emphasis = source.match(/^(\*{1,2}|_{1,2})[^*_]+\1$/u)?.[1];
    if (emphasis && !/[*_]/.test(current)) return replaceBody(emphasis + current + emphasis);
    const font = source.match(fullFont);
    const utterance = (font?.[2] || source).trim();
    if (!quoted.test(utterance) && !dash.test(utterance)) return translated;
    let spoken = (font && current.match(fullFont)?.[2]) || current;
    if (/[<>⟦⟧]/.test(spoken)) return translated;
    if (quoted.test(utterance) && !dash.test(spoken) && !quoted.test(spoken) && !/["«»“”*]/.test(spoken)) {
        spoken = /[а-яё]/iu.test(spoken) ? '«' + spoken + '»' : utterance[0] + spoken + utterance.at(-1);
    }
    if (font) spoken = font[1] + spoken + font[3];
    return replaceBody(spoken);
}

function voicesOf(text) {
    const quotes = speechColours(text).quotes;
    const plain = letters(text).trim();
    if (quotes.length || !(dash.test(plain) || quoted.test(plain))) return quotes;
    const color = text.match(/<font\s+color\s*=\s*["']?(#?[0-9a-f]{3,8})/i)?.[1];
    return [color || null];
}

// Dash dialogue can follow a sentence or resume after an attribution.
// Only match uncoloured speech within one actor's line. Keep all other
// structure, number and markup checks in force.
function dashEquivalent(before, after, voices, other) {
    if (voices.some(Boolean) || other.some(Boolean)) return false;
    const source = before.trim();
    const target = after.trim();
    if (voices.length === 1 && other.length === 0) {
        return /^[^"“”«»]+[.!?…:]\s+["“«][^"“”«»]+["”»]$/u.test(source)
            && /^[^"“”«»]+[.!?…:]\s+[—–]\s+\p{Lu}[^"“”«»]*$/u.test(target);
    }
    if (voices.length !== 2 || other.length > 1) return false;
    // "Wait," she said. "Come back." → — Стой, — сказала она. — Вернись.
    // A narrative lead-in must survive on the same actor line.
    const interrupted = /^([^"“”«»]*)["“«][^"“”«»]+["”»]([^"“”«»]+)["“«][^"“”«»]+["”»]$/u.exec(source);
    if (!interrupted || !/\p{L}/u.test(interrupted[2])) return false;
    const speech = interrupted[1].trim()
        ? /^[^"“”«»—–]+[.!?…:]\s+([—–«].*)$/u.exec(target)?.[1] : target;
    if (!speech) return false;
    const body = dash.test(speech) ? speech.slice(1).trim() : /^«([^«»]+)»[.!?…]?$/u.exec(speech)?.[1];
    if (!body || /["“”«»]/.test(body)) return false;
    const parts = body.split(/\s+[—–]\s+/u);
    return parts.length === 3 && parts.every(s => /\p{L}/u.test(s))
        && /[,!.?…]$/u.test(parts[0]) && /[,!.?…]$/u.test(parts[1]);
}

function sameVoice(original, translated) {
    const voices = voicesOf(original);
    const other = voicesOf(translated);
    const before = letters(original);
    const after = letters(translated);
    const same = voices.length === other.length && voices.every((voice, n) => voice === other[n]);
    if (!same && !dashEquivalent(before, after, voices, other)) return false;
    if (/\p{L}/u.test(before) !== /\p{L}/u.test(after)) return false;
    return consistentNumbers(before, after);
}

function structure(text) {
    return (text.replace(tag, '').match(/⟦\d+⟧|\*+|(?<!\p{L})_+|_+(?!\p{L})|~~|\]\([^\n)]*\)|<!--|-->|\{\{|\}\}|^>|^#{1,6}\s/gu) || []).join(' ');
}

function restoreLine(source, translated, parts) {
    const original = source.trim();
    const prefix = original.match(leadingTokens)?.[0];
    const suffix = original.match(trailingTokens)?.[0];
    // Repair a dropped boundary marker only if the translated line has a
    // unique corresponding edge. Never guess where a missing inline span went.
    if (prefix && !/^⟦/.test(translated) && metadata(prefix, parts)) translated = prefix + translated;
    if (suffix && !/⟧$/.test(translated) && metadata(suffix, parts)) translated += suffix;
    const wrapped = restoreWrapper(original, translated);
    if (structure(original) !== structure(wrapped)) return null;
    const recovered = keepSpeechColours(original, wrapped);
    const tags = original.match(tag) || [];
    let i = 0;
    let valid = true;
    const restored = recovered.replace(tag, value => {
        const expected = tags[i++];
        // Restore the original attributes, including each speaker's colour.
        if (tagName(value) !== tagName(expected)) valid = false;
        return expected || '';
    });
    if (!valid || i !== tags.length) return null;
    const originalLines = actorLines(original, parts);
    const translatedLines = actorLines(restored, parts);
    if (originalLines.length !== translatedLines.length || originalLines.some((line, n) => !sameVoice(line, translatedLines[n]))) return null;
    return source.replace(/\S.*\S|\S/, () => restored);
}

/** Restore the source line boundaries. Return null if a complete translation cannot be verified. */
export function restoreDisplay({ masked, parts }, raw) {
    const label = /^\s*(?:translation|перевод)\s*:\s*/iu;
    const output = label.test(masked) ? String(raw ?? '').trim() : cleanTranslation(raw).replace(label, '');
    const lines = output.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    let next = 0;
    let valid = true;
    const restored = masked.replace(/[^\r\n]+/g, source => {
        const content = source.trim();
        if (!content) return source;
        const prefix = content.match(leadingTokens)?.[0]?.trim();
        if (prefix && metadata(prefix, parts)) {
            if (content === prefix && lines[next] !== prefix) return source;
            if (content !== prefix && lines[next] === prefix) next++;
        }
        if (lines[next] == null) { valid = false; return source; }
        const line = restoreLine(source, lines[next++], parts);
        if (line == null) valid = false;
        return line || source;
    });
    if (!valid || next !== lines.length) return null;
    return restored.replace(token, (_, i) => parts[i]);
}

// A blank line inside a multi-line block or comment is not a paragraph break.
const boundary = /<!--[\s\S]*?(?:-->|$)|```[\s\S]*?(?:```|$)|<\/?(?:div|table|style|script|details|span|font|code|pre|blockquote)\b[^>]*>|\r?\n(?:[ \t]*\r?\n)+/gi;

export function closedParagraphs(text) {
    let start = 0;
    let depth = 0;
    const paras = [];
    for (const match of text.matchAll(boundary)) {
        const item = match[0];
        if (item.startsWith('<!--')) {
            if (/^<!--\s*VTK_START\s*-->$/i.test(item)) depth++;
            if (/^<!--\s*VTK_END\s*-->$/i.test(item)) depth = Math.max(0, depth - 1);
        } else if (item.startsWith('<')) {
            depth = Math.max(0, depth + (item.startsWith('</') ? -1 : 1));
        } else if (!depth && /^\r?\n/.test(item)) {
            const paragraph = text.slice(start, match.index);
            const end = match.index + item.length;
            if (paragraph.trim()) paras.push({ text: paragraph, start, end });
            start = end;
        }
    }
    return paras;
}
