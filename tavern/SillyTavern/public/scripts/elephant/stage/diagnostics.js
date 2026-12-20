// Opt in per chat, memory only. Do not retain headers, images or credentials.
const sessions = new WeakMap();
const redact = value => String(value ?? '')
    .replace(/data:image\/[^\s"]+/gi, '[изображение]')
    .replace(/(?:sk-|Bearer\s+)[a-z0-9._-]+/gi, '[ключ]')
    .slice(0, 40000);
export function enableTrace(chat, enabled) {
    if (enabled) sessions.set(chat, []);
    else sessions.delete(chat);
}
export const records = chat => sessions.get(chat);
export function trace(chat, task, input = '') {
    const list = records(chat);
    if (!list) return () => {};
    const start = Date.now();
    const row = { task, at:new Date(start).toLocaleTimeString('ru-RU'), input:redact(input), result:'В работе' };
    list.unshift(row);
    list.length = Math.min(16,list.length);
    return (result, output, data) => {
        row.elapsed = Date.now() - start;
        row.result = redact(result);
        row.output = redact(output);
        row.model = redact(data?.model);
        const tokens = data?.usage?.total_tokens;
        row.tokens = Number.isSafeInteger(tokens) && tokens >= 0 ? tokens : undefined;
        row.reason = redact(data?.finish_reason);
    };
}
