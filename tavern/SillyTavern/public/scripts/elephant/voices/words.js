import { ringing, stumble } from './beats.js';

const sounds = new Set(['whisper','fear','shout','stammer','hypnosis','cold','signal','thought','chime']);
const imagery = new Set(['memory','warm','reveal']);
const filler = /^(?:это|она|они|его|ему|тебе|меня|тебя|как|что|тут|уже|или|the|and|she|you|are|was|that|this)$/iu;

// Work on what the reader sees. The translated line may have no trace of
// the original focus, including different names and punctuation.
function phraseFor(text, fx) {
    if (fx === 'stammer') {
        const word = text.match(stumble)?.[1];
        if (word) return word;
    }
    if (fx === 'chime') return text.match(ringing)?.[0];
    const prose = text.replace(/^\s*[\p{L}’' -]{1,48}[:：]\s*/u, '');
    const quote = prose.match(/[«“"]([^»”"\n]{1,500})[»”"]/u)?.[1]
        || prose.match(/^\s*[—–-]\s*(.+?)(?:\s+[—–-]\s|$)/u)?.[1];
    // Don't accent an incidental name in ordinary narration.
    if (!quote && !/^[—–-]/u.test(prose) && !sounds.has(fx)) return;
    const line = quote || prose;
    const words = [...line.matchAll(/[\p{L}\p{M}\d]+(?:[’'-][\p{L}\p{M}\d]+)*/gu)]
        .filter(m => m[0].length <= 24 && m[0].length >= 2);
    const strong = words.find(m => /^\p{Lu}{3,}$/u.test(m[0]))
        || words.find(m => /^[!…]/u.test(line[m.index + m[0].length] || ''));
    if (strong) return strong[0];
    if (!quote) {
        const cue = line.match(/дрогнул\p{L}*|(?:за)?дрож\p{L}*|помех[аи]|треск|сигнал|ш[её]пот\p{L}*|(?:про)?шеп\p{L}*|(?:за|вы)?крик\p{L}*|гипно\p{L}*|ледян\p{L}*|холодн\p{L}*|мысленно|(?:whisper|trembl|shout|stammer)\p{L}*|static/iu);
        if (cue) return cue[0];
    }
    const candidates = words.filter(m => !filler.test(m[0]) && m[0].length > 2);
    return (candidates.at(-1) || words.at(-1))?.[0];
}

// Keep one cinematic moment and up to three word accents. The optional
// director hint wins, local cues catch other speakers and translated speech.
export function wordPlan(texts, beat, direction, cues) {
    const plan = new Map();
    function add(index, fx, explicit) {
        if (plan.size >= 3 || plan.has(index) || !texts[index] || index < 0 || index >= 60) return;
        const line = texts[index].slice(0, 2500);
        const exact = explicit && direction?.focus && line.includes(direction.focus) ? direction.focus : '';
        const phrase = exact || phraseFor(line, fx);
        if (!phrase || phrase.length > 48 || !/\p{L}|\d/u.test(phrase)) return;
        // Splitting the text of a multiword actionable prop would make its
        // inline button disappear. Reserve the entire prop for interaction.
        const lower = phrase.toLowerCase();
        if (direction?.objects?.some(o => !o.kind && [o.quote,o.name].some(v => {
            const item = v.toLowerCase();
            return item && (item.includes(lower) || lower.includes(item));
        }))) return;
        plan.set(index, {phrase, fx});
    }
    if (beat && beat.fx !== 'exposed') {
        const fx = beat.fx === 'interrupt' ? 'shout' : beat.fx;
        if (sounds.has(fx) || imagery.has(fx)) add(beat.index, fx, true);
    }
    for (const [index, fx] of cues) {
        if (index !== beat?.index && sounds.has(fx)) add(index, fx);
    }
    return plan;
}

// Animate one short word by letter, or a short phrase by whole words.
// Leave joined scripts, emoji, links and props intact. After motion settles,
// history has one plain span per accent and no lingering animated layers.
const letters = /^[\p{Script=Latin}\p{Script=Cyrillic}‑–-]{2,16}$/u;
export function motionUnits(word) {
    if (letters.test(word)) return Array.from(word);
    const parts = word.split(/(\s+)/u);
    if (word.length <= 36 && parts.length <= 5 && parts.length > 1 && parts.every((part,i) => i % 2 || letters.test(part))) return parts;
    return [];
}

export function playWords(block) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const mark = block.querySelector('span.et-focus[data-voice]');
    if (!mark || mark.classList.contains('et-word-live')) return;
    const word = mark.textContent;
    const units = mark.childElementCount ? [] : motionUnits(word);
    if (units.length) {
        const phrase = /\s/u.test(word);
        const pieces = units.map((text, index) => {
            if (!text.trim()) return text;
            const glyph = document.createElement('span');
            glyph.className = 'et-glyph';
            glyph.textContent = text;
            glyph.style.setProperty('--et-i', phrase ? index * 2 : index);
            return glyph;
        });
        if (!phrase) mark.classList.add('et-lettered');
        mark.replaceChildren(...pieces);
    }
    mark.classList.add('et-word-live');
    setTimeout(() => {
        mark.classList.remove('et-word-live','et-lettered');
        if (units.length && mark.textContent === word && !mark.querySelector('button')) mark.textContent = word;
    }, 2550);
}
