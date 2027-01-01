const RECALL_WORDS = new Set([
    'about', 'after', 'again', 'before', 'could', 'should', 'their', 'there',
    'these', 'those', 'through', 'would', 'where', 'which',
    'врод', 'когд', 'кото', 'можн', 'посл', 'пото', 'пере',
    'поче', 'прос', 'сейч', 'снов', 'тако', 'чтоб',
]);

export function recallWords(text) {
    return new Set((String(text ?? '').toLowerCase().replaceAll('ё', 'е').match(/\p{L}{4,}/gu) ?? [])
        .map(word => /[а-я]/u.test(word) ? word.slice(0, 4) : word)
        .filter(word => !RECALL_WORDS.has(word)));
}
