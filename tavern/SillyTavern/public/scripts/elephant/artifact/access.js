const phrase = text => typeof text === 'string' ? text.normalize('NFC').replace(/\s+/gu, ' ').trim() : '';

export function verifyCandidate(result, evidence) {
    const candidate = result?.candidate;
    if (!candidate || !['held', 'granted', 'within_reach'].includes(candidate.access)) return null;
    const source = evidence.find(line => line.message === candidate.message);
    const quote = phrase(candidate.quote);
    const name = phrase(candidate.name);
    if (!source || quote.length < 12 || quote.length > 420 || !name || name.length > 100) return null;
    if (!phrase(source.text).includes(quote) || !quote.toLowerCase().includes(name.toLowerCase())) return null;
    return { name, access: candidate.access, message: source.message, quote };
}

export function matchesCandidate(title, candidate) {
    return phrase(title).toLowerCase() === candidate.name.toLowerCase();
}
