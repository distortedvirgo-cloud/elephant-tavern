// Display text only. Never infer private feelings from the game snapshot.
const cues = [
    ['memory', /в памяти всплыл|перед глазами промелькнуло прошлое|a memory resurfaced/iu],
    ['hypnosis', /гипнотическ(?:ий|им) голос|hypnotic voice/iu],
    ['cold', /ледяным тоном|холодным голосом|icy tone/iu],
    ['stammer', /(?:^|[«“" ])(\p{L})-\1-\1/iu],
    ['shout', /!!|[!?]![!?]?|(?:^|[^\p{L}])(?:закричал|крикнул|заорал|выкрикнул|рявкнул|вскрикнул|прокричал|кричит|орёт|shouts?|shouted|screams?|screamed|yelled)/iu],
    ['fear', /дрожащим голосом|голос (?:дрогнул|задрожал|сорвался)|запинаясь|застыл[аи]? от ужаса|в ужасе|в панике|voice (?:shook|trembled)|stammered|terrified/iu],
    ['whisper', /ш[её]пот|шепнул|шептал|шепчет|вполголоса|едва слышно|whisper|under (?:her|his|their) breath/iu],
    ['signal', /помех[аи]|треск рации|по рации|экран (?:замигал|вспыхнул)|сигнал прервался|сообщение на экране|\b(?:static crackled|radio crackled|signal lost|incoming message)\b/iu],
    ['thought', /мысленно|телепатич|прозвучал[ао]? в (?:его |её |моей |твоей )?голове|telepath|inside (?:your|my|his|her) head/iu],
    ['reveal', /внезапно|вдруг|в этот миг|и тут до (?:неё|него) дошло|suddenly|all at once/iu],
    ['warm', /улыбнул|улыбается|с улыбкой|рассмеял|мягко улыб|\b(?:smiled|smiles|laughed|grinned)\b/iu],
];
export function chooseBeat(texts, direction, aligned) {
    const index = (direction?.beat || 0) - 1;
    const valid = index >= 0 && index < texts.length && aligned;
    if (valid && direction.fx) return { index, fx: direction.fx };
    const lines = texts.map(text => text.trim().slice(0, 2500));
    for (const [fx, pattern] of cues) {
        const hit = lines.findIndex(t => pattern.test(t) || (fx === 'shout' && /[А-ЯЁA-Z]{4,}[^.!?\n]{0,40}!/u.test(t)));
        if (hit < 0) continue;
        const speech = t => /^[«“"—–-]/u.test(t || '');
        // A speech tag often stands in a paragraph before the spoken words.
        const next = ['whisper','fear','shout','thought','stammer','hypnosis','cold'].includes(fx) && !/[«“"]/.test(lines[hit]) && speech(lines[hit+1]);
        return { index: next ? hit + 1 : hit, fx };
    }
    if (direction?.fx && lines.length === 1) return { index: 0, fx: direction.fx };
    return null;
}
