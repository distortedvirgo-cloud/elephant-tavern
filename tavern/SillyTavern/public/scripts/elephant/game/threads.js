// Public story threads are anchored to the reply, never to private plans.
const clean = (s, max) => typeof s === 'string' && s.trim().length <= max && !/[<>\n\r{}]/.test(s) ? s.trim() : '';
const active = s => (s.threads || []).filter(t => !t.closed);
export function threadContext(state) {
    return active(state).map(({ id, title, beats }) => ({ id, title, last: beats.at(-1).quote }));
}

export function advanceThreads(state, input, reply) {
    const changes = [];
    if (!Array.isArray(input)) return changes;
    const threads = state.threads ??= [];
    for (const raw of input.slice(0, 3)) {
        const quote = clean(raw?.quote, 180);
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
        thread.beats.push({ quote, time:state.time, place:state.location });
        if (thread.beats.length > 5) thread.beats.splice(1,1);
        changes.push(thread.title);
    }
    state.threads = [...active(state), ...threads.filter(t => t.closed).slice(-6)];
    return changes;
}

export function nextThread(s) {
    if (s.enc || s.storySteps % 3 !== 0) return null;
    const due = active(s).filter(t => s.storySteps - t.last >= 3).sort((a,b) => a.last-b.last);
    return due.length ? due[Math.floor(s.storySteps / 3) % due.length] : null;
}
