// A word target is deliberately separate from SillyTavern's token-based auto-continue.
const MAX_CONTINUATIONS = 4;
const OOC = /^\s*(?:[([]\s*)?(?:ooc|вне роли)\s*(?:[\])]|[:：\-–—])/iu;
const partials = new WeakMap();

function prose(text) {
    return String(text ?? '')
        .replace(/<!--[^]*?-->/g, ' ')
        .replace(/<(think|thinking|reasoning|analysis)\b[^>]*>[^]*?<\/\1\s*>/gi, ' ')
        .replace(/<[^>]+>|&(?:#\d+|#x[\da-f]+|[a-z]+);/gi, ' ');
}

export function countReplyWords(text) {
    return prose(text).match(/\p{L}[\p{L}\p{M}\p{N}]*(?:[-'’][\p{L}\p{M}\p{N}]+)*/gu)?.length ?? 0;
}

export function replyWordTarget(value) {
    const number = Number(value);
    return Number.isFinite(number) ? Math.max(0, Math.min(500, Math.floor(number))) : 0;
}

export function needsWordContinuation(message, chunk, type, target, playerText) {
    if (!message || message.is_user || message.is_system) return false;
    if (!['normal', 'regenerate', 'swipe', 'continue'].includes(type)) return false;
    if (type !== 'continue') partials.delete(message);
    if (OOC.test(playerText ?? '') || OOC.test(prose(message.mes))) return false;
    const words = countReplyWords(message.mes);
    if (!words || words >= target || countReplyWords(chunk) < (type === 'continue' ? 2 : 1)) return false;

    const previous = partials.get(message);
    const normalizedChunk = prose(chunk).replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim().toLowerCase();
    if (previous && (previous.attempts >= MAX_CONTINUATIONS || words <= previous.words || previous.chunks.has(normalizedChunk))) return false;
    const chunks = previous?.chunks ?? new Set();
    chunks.add(normalizedChunk);
    partials.set(message, { attempts: (previous?.attempts ?? 0) + 1, words, chunks });
    return true;
}
