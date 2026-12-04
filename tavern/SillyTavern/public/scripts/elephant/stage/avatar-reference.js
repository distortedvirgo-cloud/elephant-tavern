import { render as renderPrompt } from '../game/prompts.js';
import { callHelper, ctx, helperProfileId } from './helper.js';


export function parseAvatarReference(text, identity = '') {
    try {
        const data = JSON.parse(String(text).trim().replace(/^```(?:json)?\s*|\s*```$/gi, ''));
        if (!Number.isInteger(data?.subjects) || !Array.isArray(data.shared)
            || !['none', 'different_identity', 'species', 'distinctive_feature'].includes(data.conflict)) return null;
        if (data.subjects !== 1 || !data.shared.some(feature => typeof feature === 'string' && feature.trim())) return '';
        if (data.conflict === 'different_identity' || data.conflict === 'species') return '';
        const quoted = typeof data.conflict_card === 'string' ? data.conflict_card.trim().toLowerCase() : '';
        if (data.conflict === 'distinctive_feature' && quoted && !quoted.includes('[colour omitted]') && identity.toLowerCase().includes(quoted)
            && typeof data.conflict_image === 'string' && data.conflict_image.trim()) return '';
        if (typeof data.appearance !== 'string') return null;
        const appearance = data.appearance.split(',').filter(trait => !/\b(?:style|expression|smil(?:e|ing)|clothing|outfit|background|pose)\b/i.test(trait)).join(',');
        return [...new Set([data.hair, data.eyes, appearance]
            .filter(value => typeof value === 'string').map(value => value.replace(/[<>\r\n]/g, ' ').trim()).filter(Boolean))]
            .join(', ').slice(0, 320);
    } catch { return null; }
}

// The verifier needs identifying features, but a stale hair or eye colour in the card is not identity evidence.
export function avatarIdentityDescription(description) {
    return String(description ?? '').slice(0, 4500)
        .replace(/\b(?:(?:light|dark|bright|deep)\s+)?(?:black|brown|blon[de]+|red|orange|auburn|blue|green|grey|gray|white|pink|purple|violet|golden|silver)\s+(?:hair\b|eyes\b)/giu, '[colour omitted]')
        .replace(/(?:черн|чёрн|каштанов|рус|светл|темн|тёмн|рыж|красн|бел|серебрист|сед|син|голуб|зелен|зелён|кар|сер|фиолетов|розов)[\p{L}]*\s+(?:волос[\p{L}]*|глаз[\p{L}]*)/giu, '[colour omitted]');
}

async function avatarImage(url) {
    const source = new URL(url, location.href);
    if (source.origin !== location.origin) return '';
    const response = await fetch(source, { cache: 'no-cache', redirect: 'error', signal: AbortSignal.timeout(3500) });
    if (!response.ok) return '';
    const blob = await response.blob();
    if (!/^image\/(?:png|jpe?g|webp|gif|avif)$/i.test(blob.type) || blob.size > 4_000_000) return '';
    const bitmap = await createImageBitmap(blob);
    try {
        const scale = Math.min(1, 512 / Math.max(bitmap.width, bitmap.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(bitmap.width * scale));
        canvas.height = Math.max(1, Math.round(bitmap.height * scale));
        const painter = canvas.getContext('2d');
        painter.fillStyle = '#eee';
        painter.fillRect(0, 0, canvas.width, canvas.height);
        painter.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        return canvas.toDataURL('image/jpeg', 0.84);
    } finally { bitmap.close(); }
}

function fingerprint(text) {
    let hash = 2166136261;
    for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
    return (hash >>> 0).toString(36);
}

export async function avatarAppearance(settings, character) {
    if (settings.useAvatarReference === false || !character?.avatarUrl || character.group) return '';
    const image = await avatarImage(character.avatarUrl).catch(() => '');
    if (!image) return '';
    const description = avatarIdentityDescription(character.description);
    const route = [settings.helperModel, helperProfileId(settings), settings.allowMainModel];
    const system = renderPrompt('avatar_reference', { format: renderPrompt('avatar_reference_format') });
    const key = fingerprint(JSON.stringify([route, character.name, description, system]) + image);
    const cache = settings.dnaAvatar ??= {};
    const existing = Object.hasOwn(cache, character.key) ? cache[character.key] : null;
    if (existing?.key === key && (existing.retryAt == null || existing.retryAt > Date.now())) return existing.appearance;
    let appearance = '', retryAt;
    try {
        const answer = await callHelper(settings, system,
            JSON.stringify({ target: character.name, card: description }), 650, { json: true, image, requireComplete: true });
        const parsed = parseAvatarReference(answer, `${character.name}\n${description}`);
        if (parsed === null) throw new Error('incomplete-avatar-review');
        appearance = parsed;
    } catch {
        // Providers without image input still use the ordinary text reference.
        retryAt = Date.now() + 10 * 60_000;
    }
    cache[character.key] = { key, appearance, retryAt };
    if (!retryAt) ctx().saveSettingsDebounced();
    return appearance;
}
