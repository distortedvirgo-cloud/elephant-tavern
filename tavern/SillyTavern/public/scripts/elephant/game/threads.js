import { hashText } from '../memory/translate.js';
import { placeKey } from './place-history.js';
import { publicText } from './story-memory.js';
import { recallWords } from './recall.js';

// Public story threads are anchored to the reply, never to private plans.
const clean = (s, max) => typeof s === 'string' && s.trim().length <= max && !/[<>\n\r{}]/.test(s) ? s.trim() : '';
const active = s => (s.threads || []).filter(t => t?.beats?.length && !t.closed);

// Quotes belong to a specific message and swipe. An invalid beat also breaks
// the chain of consequences after it. Old saves without receipts still load.
export function trimThreadSources(state, chat) {
    if (!Array.isArray(state.threads)) return;
    const safe = publicText(state);
    state.threads = state.threads.filter(t => {
        if (!Array.isArray(t?.beats) || !safe(t.title)) return false;
        const bad = t.beats.findIndex(beat => {
            if (!beat?.quote || !safe(beat.quote) || !safe(beat.place)) return true;
            if (!beat.source) return false;
            if (!Array.isArray(beat.source)) return true;
            const [index, hash, swipe] = beat.source;
            const msg = chat[index];
            return !msg || (msg.swipe_id ?? 0) !== swipe || hashText(msg.mes) !== hash;
        });
        if (bad >= 0) {
            t.beats.length = bad;
            t.last = t.beats.at(-1)?.step ?? t.started;
            t.closed = false;
        }
        return t.beats.length > 0;
    });
}

export function threadContext(state) {
    return active(state).map(({ id, title, beats }) => ({ id, title, last: beats.at(-1).quote }));
}

export function advanceThreads(state, input, reply, source) {
    const changes = [];
    if (!Array.isArray(input)) return changes;
    const safe = publicText(state);
    const threads = state.threads ??= [];
    for (const raw of input.slice(0, 3)) {
        const quote = clean(raw?.quote, 180);
        if (!safe(quote) || !safe(raw?.title) || !safe(state.location)) continue;
        if (quote.length < 10 || !reply.includes(quote) || threads.some(t => t.beats.some(b => b.quote === quote))) continue;
        let thread = active(state).find(t => t.id === raw.id);
        if (raw.phase === 'open') {
            const title = clean(raw.title, 52);
            if (!title || active(state).length >= 5 || threads.some(t => t.title.toLowerCase() === title.toLowerCase())) continue;
            thread = { id:'t' + state.storySteps + '-' + threads.length, title, beats:[], started:state.storySteps };
            threads.push(thread);
        } else if (!thread || !['advance','close'].includes(raw.phase)) continue;
        if (thread.last === state.storySteps) continue;
        thread.last = state.storySteps;
        thread.closed = raw.phase === 'close';
        thread.beats.push({ quote, time:state.time, place:state.location, step:state.storySteps, source });
        if (thread.beats.length > 5) thread.beats.splice(1,1);
        changes.push(thread.title);
    }
    state.threads = [...active(state), ...threads.filter(t => t.closed).slice(-6)];
    return changes;
}

// Rank by what the player is actually pursuing. A dormant thread only
// resurfaces locally, with wider intervals. Reading a prompt never mutates
// the snapshot, so a swipe has the same candidates.
export function nextThread(s, { playerText, narration, journey } = {}) {
    if (s.enc || s.play?.task || s.play?.window || ['choice','tension'].includes(s.tempo?.kind)) return null;
    const candidates = active(s);
    if (!candidates.length) return null;
    const chosen = recallWords(playerText);
    const nearby = recallWords(narration);
    const here = placeKey(s.location);
    const destination = journey && !journey.explore && placeKey(journey.path.at(-1));
    let best = null;
    let score = 0;
    for (const thread of candidates) {
        const age = s.storySteps - thread.last;
        if (age < 2) continue;
        const beat = thread.beats.at(-1);
        const place = placeKey(beat.place);
        const local = place === here || place === destination;
        let direct = 0;
        let echoes = 0;
        for (const word of recallWords(thread.title + ' ' + beat.quote)) {
            if (chosen.has(word)) direct++;
            if (nearby.has(word)) echoes++;
        }
        const returnVisit = (s.tempo?.kind === 'arrival' && here === place && here) || (place && place === destination);
        const due = age >= 3 && s.storySteps % 3 === 0 && (age <= 5 || [10, 22].some(n => age >= n && age < n + 3));
        if (!direct && !(local && (returnVisit || due || (echoes >= 2 && age >= 4)))) continue;
        const rank = 10 * direct + 2 * echoes + (returnVisit ? 5 : local ? 2 : 0) + 1 / age;
        if (rank > score) { best = thread; score = rank; }
    }
    return best;
}
