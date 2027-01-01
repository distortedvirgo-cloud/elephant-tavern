// Display text only. Never infer private feelings from the game snapshot.
export const stumble = /(?:^|[^\p{L}])((\p{L})[-‑–]\2(?:[-‑–]\2)*\p{L}*)/iu;
export const ringing = /д(?:з[ыи]|и)нь(?:[-‑](?:динь|дон|дз[ыи]нь))*|зазвенел[аио]?|прозвенел[аио]?|звон колокол(?:ьчик)?(?:а|ов)?|\b(?:chimed?|ding(?:-ding)?|clang)\b/iu;

const cues = [
    ['memory', /в памяти всплыл|перед глазами промелькнуло прошлое|a memory resurfaced/iu],
    ['hypnosis', /гипнотическ(?:ий|им) голос|под гипнозом|гипнотизирующ|hypnotic voice/iu],
    ['cold', /ледяным (?:тоном|голосом)|холодным (?:тоном|голосом)|холодно (?:сказал|произн[её]с)|icy tone/iu],
    ['stammer', stumble],
    ['shout', /!!|[!?]![!?]?|(?:^|[^\p{L}])(?:закричал|крикнул|заорал|выкрикнул|рявкнул|вскрикнул|прокричал|кричит|орёт|shouts?|shouted|screams?|screamed|yelled)/iu],
    ['chime', ringing],
    ['fear', /дрожащим голосом|голос (?:у (?:не[её]|него|меня) )?(?:дрогнул|задрожал|дрожал|дрожит|сорвался)|запнул(?:ся|ась)|дрожь(?:ю)? в голосе|запинаясь|застыл[аи]? от ужаса|в ужасе|в панике|voice (?:shook|trembled)|stammered|terrified/iu],
    ['whisper', /ш[её]пот|шепнул|шептал|шепчет|прошепта|вполголоса|едва слышно|whisper|under (?:her|his|their) breath/iu],
    ['signal', /помех[аи]|треск рации|по рации|экран (?:замигал|вспыхнул)|сигнал прервался|сообщение на экране|\b(?:static crackled|radio crackled|signal lost|incoming message)\b/iu],
    ['thought', /мысленно|телепатич|прозвучал[ао]? в (?:его |её |моей |твоей )?голове|telepath|inside (?:your|my|his|her) head/iu],
    ['reveal', /внезапно|вдруг|в этот миг|и тут до (?:неё|него) дошло|suddenly|all at once/iu],
    ['warm', /улыбнул|улыбается|с улыбкой|рассмеял|мягко улыб|\b(?:smiled|smiles|laughed|grinned)\b/iu],
];
// A lens change is reserved for what the viewpoint character actually sees.
// Ignore predictions, character dialogue, and someone else falling asleep.
const blackout = /^(?:ты (?:теряешь|потерял[аи]?) сознание|в глазах (?:у тебя )?потемнело|сознание покинуло тебя|you (?:black(?:ed)? out|(?:lose|lost) consciousness)|your vision (?:fades|faded) to black)(?!\p{L})/iu;
const wake = /^(?:ты (?:просыпаешься|очнул(?:ась|ся)|проснул(?:ась|ся)|приходишь в себя)|you (?:wake up|woke up|awaken(?:ed)?|regain(?:ed)? consciousness))(?!\p{L})/iu;
const incoming = /^(?:новое сообщение от|(?:на (?:телефон|экран)\p{L}* )?(?:пришло|поступило|высветилось) (?:новое )?(?:сообщение|смс)|входящее сообщение|(?:incoming|new) (?:text |chat )?message|you (?:receive|received) a (?:text|message))(?!\p{L})/iu;

function moment(lines, cast) {
    for (let i = 0; i < lines.length; i++) {
        const text = lines[i];
        if (!text.endsWith('?')) {
            if (blackout.test(text)) return {index:i, fx:'blackout'};
            if (wake.test(text)) return {index:i, fx:'wake'};
            if (incoming.test(text)) return {index:i, fx:'incoming'};
        }
        if (!i || !/[—–-][»”"]?$/u.test(lines[i - 1])) continue;
        const label = j => (cast?.[j] || lines[j].match(/^([\p{L}’'-]{1,42})[:：]\s/u)?.[1] || '').toLowerCase();
        if (label(i) && label(i - 1) && label(i) !== label(i - 1)) return {index:i, fx:'interrupt'};
    }
}

// The primary cue can light the scene. The remaining speech cues only
// colour individual words, so two voices needn't share one emotion.
export function speechCues(texts, cast) {
    const lines = texts.slice(0, 60).map(text => text.trim().slice(0, 2500));
    const accents = new Map();
    const speech = t => /^(?:[\p{L}’' -]{1,48}[:：]\s*)?[«“"—–-]/u.test(t || '');
    const actor = i => (cast?.[i] || lines[i]?.match(/^([\p{L}’' -]{1,48})[:：]\s*/u)?.[1] || '').trim().toLowerCase();
    for (const [fx, pattern] of cues) {
        for (let i = 0; i < lines.length; i++) {
            const t = lines[i];
            const match = pattern.exec(t);
            const loud = fx === 'shout' && /[А-ЯЁA-Z]{4,}[^.!?\n]{0,40}!/u.test(t);
            if (!loud && (!match || /(?:^|[^\p{L}])(?:не|not|never)\s*$/iu.test(t.slice(0, match.index)))) continue;
            const next = ['whisper','fear','shout','thought','hypnosis','cold'].includes(fx)
                && !/[«“"]/.test(t) && !speech(t) && speech(lines[i + 1])
                && (!actor(i) || !actor(i + 1) || actor(i) === actor(i + 1));
            const at = next ? i + 1 : i;
            if (!accents.has(at)) accents.set(at, fx);
        }
    }
    return accents;
}

export function chooseBeat(texts, direction, aligned, cast = direction?.cast, accents) {
    const index = (direction?.beat || 0) - 1;
    const valid = index >= 0 && index < texts.length && aligned;
    const lines = texts.map(text => text.trim().slice(0, 2500));
    const visible = moment(lines, cast?.length === lines.length ? cast : []);
    if (valid && direction.fx && visible?.index !== index) return { index, fx: direction.fx };
    if (visible) return visible;
    // A translated or reformatted reply may lose the line number. An exact
    // anchor is safe only when it belongs to a single visible paragraph.
    if (direction?.fx && direction.focus) {
        const at = lines.findIndex(t => t.includes(direction.focus));
        if (at >= 0 && !lines.slice(at + 1).some(t => t.includes(direction.focus))) {
            return { index:at, fx:direction.fx };
        }
    }
    const first = (accents || speechCues(lines, cast)).entries().next().value;
    if (first) return { index:first[0], fx:first[1] };
    if (direction?.fx && lines.length === 1) return { index: 0, fx: direction.fx };
    return null;
}
