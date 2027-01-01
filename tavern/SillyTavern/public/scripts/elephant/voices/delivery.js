// An actor hint belongs to one visible line. It is never a speaker's dialogue
// or evidence for a game event. Only these values can choose presentation.
export const deliveries = {
    whisper: ['Шёпот', 'volume-low'],
    shout: ['Крик', 'volume-high'],
    thought: ['Мысль', 'cloud'],
    fear: ['Испуг', 'heart-pulse'],
    stammer: ['Запинка', 'ellipsis'],
    signal: ['По связи', 'tower-broadcast'],
    warm: ['Тепло', 'sun'],
    cold: ['Холодно', 'snowflake'],
};

const marker = /<!--\s*actor\b([^<>]*?)-->/i;
const hidden = /<!--[^]*?(?:-->|$)|<(think|thinking|reasoning|analysis|scratchpad)\b[^>]*>[^]*?(?:<\/\1\s*>|$)/giu;
const isName = /^[\p{L}\p{M}\p{N} .’'_-]{1,48}$/u;

function parseActor(raw) {
    const [actor, tone] = raw.split('|').map(s => s.trim());
    const fx = tone?.toLowerCase();
    if (actor && !isName.test(actor)) return;
    return { name:actor, fx:actor && Object.hasOwn(deliveries, fx) ? fx : '' };
}

// The preset also used to put comments on their own line. Carry a standalone
// marker forward once and discard it if another one takes its place.
export function actorLines(value) {
    const text = String(value || '').replace(hidden, part => /^<!--\s*actor\b/i.test(part) && marker.test(part) ? part : '')
        .replace(/([^\s])[^\S\n]*?(?=<!--\s*actor\b)/gi, '$1\n');
    const result = [];
    let pending;
    for (const line of text.split(/\r?\n|<br\s*\/?>/i)) {
        const match = line.match(marker);
        if (match) pending = parseActor(match[1]);
        const plain = line.replace(/<[^>]*>/g, '').trim();
        if (!plain || /^\[\s*🕐/u.test(plain)) continue;
        result.push(pending);
        pending = undefined;
    }
    return result;
}

export function lineHints(source) {
    if (!/<!--\s*actor\b/i.test(source)) return [];
    const lines = actorLines(source);
    if (lines.length > 60) return [];
    return lines.flatMap((m, i) => m?.name ? [[i + 1, m.name, m.fx]] : []);
}

export function explicitBeat(beat, marks) {
    // Proof and physical events have their own treatment. Speech on other
    // lines can still have local word emphasis without a second full effect.
    if (beat) {
        const fx = marks[beat.index]?.fx;
        return fx && Object.hasOwn(deliveries, beat.fx) ? { ...beat, fx } : beat;
    }
    const index = marks.findIndex(m => m?.fx);
    if (index >= 0) return { index, fx:marks[index].fx };
}
