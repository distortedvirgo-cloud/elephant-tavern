// Some completion providers embed private drafts in message content.
// Strip whole blocks before parsing fields or looking for story evidence.
export function withoutDrafts(value) {
    return String(value ?? '')
        .replace(/<!--[^]*?(?:-->|$)/gu, '')
        .replace(/<(think|thinking|reasoning|analysis|scratchpad)\b[^>]*>[^]*?(?:<\/\1\s*>|$)/giu, '');
}

export const visibleText = value => withoutDrafts(value).replace(/<[^>]+>/gu, '').trim();
