import { hashText } from '../memory/translate.js';

// An edit or swipe can precede Memory's asynchronous repaint. Never use an
// old translation with a different source or a deliberately hidden one.
export function displayedMessage(message) {
    const raw = message?.mes ?? '';
    const { display_text:shown, em_tr:translation } = message?.extra || {};
    if (typeof shown !== 'string' || !shown.trim()) return raw;
    if (translation && (translation.hidden || translation.src !== hashText(raw))) return raw;
    return shown;
}

// A delayed response belongs to these exact messages, even across edits and swipes.
export function watchMessages(context, messages, { atEnd = false } = {}) {
    const c = context();
    const chat = c.chat;
    const id = c.getCurrentChatId?.();
    const last = chat.at(-1);
    const anchors = messages.filter(Boolean).map(m => ({ m, index:chat.lastIndexOf(m), text:m.mes, swipe:m.swipe_id }));
    return () => {
        const current = context();
        return current.chat === chat && current.getCurrentChatId?.() === id && (!atEnd || chat.at(-1) === last)
            && anchors.every(({m,index,text,swipe}) => index >= 0 && chat[index] === m && m.mes === text && m.swipe_id === swipe);
    };
}

// The bar and the scene sheet share a single request for the same reply.
// Cache successful suggestions only. A later tap can retry an unavailable provider.
export function replyCache() {
    const cache = new WeakMap();
    return (message, valid, load) => {
        if (!valid()) return Promise.resolve([]);
        const existing = cache.get(message);
        if (existing?.valid()) return existing.promise;
        const entry = {valid};
        const forget = () => { if (cache.get(message) === entry) cache.delete(message); };
        entry.promise = load().then(options => {
            if (!valid() || !options.length) { forget(); return []; }
            return options;
        }).catch(error => { forget(); throw error; });
        cache.set(message,entry);
        return entry.promise;
    };
}
