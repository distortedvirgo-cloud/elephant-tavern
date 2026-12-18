// Confirm a visible discovery only. Never read hidden directions, NPC notes,
// skill values, suspected motives or the content of private reasoning.
const recognition = /^(?:ты|вы|you)\s+(?:(?:сразу|точно|теперь|наконец|отчётливо|ясно|отчетливо|сразу же|наконец-то|вдруг|всё-таки)\s+)*(?:(?:понимаешь|понимаете|понял[аи]?|осознаёшь|осознаешь|осознали|видишь|видите|знаешь|знаете|замечаешь|заметили)[,: —–]+(?:что\s+)?(?:это\s+(?:явная\s+)?ложь|(?:он|она|они|[А-ЯЁ][а-яё-]+)\s+(?:тебе\s+|вам\s+)?(?:лжёт|лжет|лгут|солгал[аи]?|врёт|врет|врут|соврал[аи]?|лгал[аи]?))|(?:раскусил[аи]?|распознал[аи]?|распознаёшь|распознаешь)\s+(?:(?:его|её|ее|их|эту)\s+)?(?:ложь|обман)|(?:realize[ds]?|realise[ds]?|know|knew|can tell|could tell|caught)\s+(?:that\s+)?(?:it(?:'s| was| is) a lie|[a-z'-]+ (?:lied|is lying|was lying|are lying|were lying)))(?=[.!…]|$)/iu;
export function discoveredLie(line) {
    // Reject quoted speech (including accusations), questions and speculation.
    if (/^[^«“"»”]{0,130}(?:выдыхает|признаётся|призналась|признался|говорит|сказал[а]?|admits|confesses|says):\s*[«“"](?:да[,.!]\s*|yes[,.!]\s*)?(?:я (?:соврал[а]?|солгал[а]?|лгал[а]?)|i lied)[.!»”"]/iu.test(line) && !/[?]|репетир|цитир|представ|во сне|мысленно|imagines|rehears/iu.test(line)) return true;
    const prose = line.replace(/«[^»]*»|“[^”]*”|"[^"]*"/gu, ' ').trim();
    if (/[«»“”"？?]|^(?:—|–|-)|(?:кажется|показалось|возможно|наверное|может быть|perhaps|maybe)/iu.test(prose)) return false;
    return prose.split(/(?:[.!…]\s+|\n+)/u).some(sentence => recognition.test(sentence.trim()));
}

export function checkedProof(record, quote, reply) {
    if (record?.skill !== 'insight' || !['crit','success','near'].includes(record.outcome)) return '';
    if (!/ложь|лж[её]|обман|вр[её]т|соврал|\b(?:lie|lies|lying|lied|deception|deceit|bluff)\b/iu.test([record.label_ru, record.action_en, record.success_en].join(' '))) return '';
    if (typeof quote !== 'string' || quote.trim().length < 10 || quote.length > 240 || !reply.includes(quote)) return '';
    return quote.trim();
}

export function lieLine(texts, proof = '') {
    const index = texts.findIndex(discoveredLie);
    if (index >= 0) return index;
    if (!proof) return -1;
    const matches = texts.map((t, i) => t.includes(proof) ? i : -1).filter(i => i >= 0);
    return matches.length === 1 ? matches[0] : -1;
}
