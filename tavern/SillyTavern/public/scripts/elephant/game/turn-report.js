// Capture the original texts and swipes, not display_text. A translation
// finishing during extraction is harmless, an edited player move is not.
export function watchTurn(chat, index, input = index - 1) {
    const snapshots = [...new Set([index, input, index - 1])].filter(i => i >= 0).map(i => {
        const message = chat[i];
        return { i, message, text:message?.mes, swipe:message?.swipe_id ?? 0 };
    });
    return () => snapshots.every(({i,message,text,swipe}) => chat[i] === message && message?.mes === text
        && (message?.swipe_id ?? 0) === swipe);
}

// A caller may already be awaiting the previous swipe. Resolve it with the
// new promise so nobody consumes a stale result in the gap between the two.
export function reportQueue() {
    const pending = new WeakMap();
    const versions = new WeakMap();
    return {
        get:message => pending.get(message)?.ready,
        has:message => pending.has(message),
        begin(chat, index, input) {
            const message = chat[index];
            if (!message) return;
            const prior = pending.get(message);
            if (prior?.current()) return;
            const matches = watchTurn(chat,index,input);
            let resolve;
            const ready = new Promise(done => { resolve = done; });
            // Finished trackers may have an economy or quest lookup in flight.
            // Keep their guard valid until the next generation on this message.
            const version = {};
            versions.set(message,version);
            const job = {
                current:() => versions.get(message) === version && matches(),
                finish:() => resolve(),
                clear() {
                    if (pending.get(message) === job) pending.delete(message);
                    resolve();
                },
                replace:resolve, ready,
            };
            pending.set(message,job);
            prior?.replace(ready);
            return job;
        },
    };
}
