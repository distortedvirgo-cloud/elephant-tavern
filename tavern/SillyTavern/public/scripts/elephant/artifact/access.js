const phrase = text => typeof text === 'string' ? text.normalize('NFC').replace(/\s+/gu, ' ').trim() : '';
const comparable = text => phrase(text).toLowerCase().replace(/ё/gu, 'е')
    .replace(/[“”„«»]/gu, '"').replace(/[‐‑–—]/gu, '-').replace(/[*_]/gu, '').trim();

export const isOoc = text => /^\s*(?:(?:[([]\s*)?(?:ooc|вне роли)\s*(?:[\])]|[:：\-–—])|\(\()/iu.test(text ?? '');

export function verifyCandidate(result, evidence) {
    const candidate = result?.candidate;
    if (!candidate || !['held', 'granted', 'within_reach'].includes(candidate.access)) return null;
    const index = String(candidate.message ?? '');
    if (!/^\d+$/u.test(index)) return null;
    const source = evidence.find(line => line.message === Number(index));
    const quote = phrase(candidate.quote);
    const name = phrase(candidate.name);
    const mention = phrase(candidate.mention) || name;
    if (!source || !name || name.length > 100 || quote.length > 520 || !comparable(mention)) return null;
    if (!comparable(source.text).includes(comparable(quote)) || !comparable(quote).includes(comparable(mention))) return null;
    if (source.role === 'inventory') {
        if (candidate.access !== 'held' || comparable(mention) !== comparable(source.text)) return null;
    } else if (isOoc(source.text) || comparable(quote) === comparable(mention)) return null;
    return { name, mention, access: candidate.access, message: source.message, quote };
}

export function matchesCandidate(title, candidate) {
    return comparable(title) === comparable(candidate.name);
}

// Veto explicit NPC possession even if both model passes misread the actor.
// Restrict the check to the immediate noun phrase to avoid matching unrelated gear.
export function heldByOther(candidate, evidence, player, characters) {
    const source = evidence.find(line => line.message === candidate.message);
    if (!source || source.role === 'inventory') return false;
    const actors = [...characters, source.role === 'character' && source.speaker]
        .map(comparable).filter(name => name && name !== comparable(player));
    if (source.role === 'character') actors.push('я', 'i');
    const text = comparable(source.text);
    const quote = comparable(candidate.quote);
    const start = text.indexOf(quote);
    const mention = comparable(candidate.mention);
    const parts = quote.split(mention);
    if (parts.length !== 2) return false;
    const prefix = text.slice(0, start + parts[0].length).trim();
    const suffix = parts[1].trim();
    return actors.some(actor => {
        const name = actor.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const holds = new RegExp(`(?:^|[^\\p{L}\\p{N}])${name} (?:держит|держу|держала?|сжимает|сжимаю|носит|ношу|holds?|is holding|am holding|wears?) (?:в (?:правой |левой )?руке |в руках )?(?:сво[йюеия] |the |a |her |his |my )?$`, 'u');
        return holds.test(prefix + ' ') || prefix.endsWith(actor + "'s") || prefix.endsWith('в руках ' + actor)
            || prefix.endsWith('в руке ' + actor) || suffix.startsWith('в руках ' + actor + '.');
    });
}
