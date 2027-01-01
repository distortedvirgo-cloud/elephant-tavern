// UI only. Never replace the quote anchoring a game fact in the original chat.
import { hashText } from './translate.js';
import { withoutDrafts } from '../stage/visible.js';

const actor = /<!--\s*actor\b[^<>]*-->/giu;
const speech = /«([^»\n]+)»|“([^”\n]+)”|„([^“”\n]+)[“”]|"([^"\n]+)"|「([^」\n]+)」/gu;
const sentences = text => text.split(/(?<=[.!?…])\s+/u);
const unwrap = text => text.trim().replace(/^(\*{1,2}|_{1,2})([^*_]+)\1$/u, '$2').trim();
const matches = (text, quote) => text === quote || text === quote + '.';
const clauses = text => (text.match(/[,;:]\s|\s[—–-]\s|\(/gu) || []).length;
const numbers = text => String(text.replaceAll('−', '-').match(/[+-]?\d+/g));

function dialogue(text) {
    const quotes = [...text.matchAll(speech)].map(match => ({ full: match[0], body: match.slice(1).find(Boolean).trim() }));
    const dash = text.match(/^[—–-]\s+(.+)$/u);
    if (!quotes.length && dash && !/\s[—–-]\s/u.test(dash[1])) return [{ full: text, body: dash[1] }];
    return quotes;
}

function lines(text) {
    // Drop whole private/document blocks. Unknown HTML, including hidden
    // elements, is not safe to flatten into a visible excerpt.
    const prose = withoutDrafts(text
        .replace(/<!--\s*VTK_START\s*-->[^]*?(?:<!--\s*VTK_END\s*-->|$)/giu, '\n')
        .replace(/```[^]*?(?:```|$)/gu, '\n')
        .replace(actor, '\n\uFFFC\n'))
        .replace(/<br\s*\/?>/giu, '\n')
        .replace(/<font\s+color\s*=\s*["']?#?[\da-f]{3,8}["']?\s*>|<\/font>|<\/?(?:i|b|em|strong)>/giu, '');
    if (/[<>{}⟦⟧]/u.test(prose)) return [];
    return prose.split(/\r?\n/u).map(unwrap).filter(line => line && !/^\[\s*🕐/u.test(line));
}

function matchingUnit(from, to, quote) {
    const a = dialogue(from);
    const b = dialogue(to);
    if (a.length !== b.length) return '';
    const spoken = a.findIndex(line => matches(line.body, quote) || line.full === quote);
    if (spoken !== -1) return a[spoken].full === quote ? b[spoken].full : b[spoken].body;
    if (matches(from, quote)) return to;
    if (a.length) return ''; // Never attach narration to a partial utterance.
    const before = sentences(from);
    const after = sentences(to);
    if (before.length !== after.length) return '';
    return after[before.findIndex(line => matches(line, quote))] || '';
}

export function shownExcerpt(message, quote) {
    const raw = message?.mes;
    const displayed = message?.extra?.display_text;
    const cache = message?.extra?.em_tr;
    if (message?.is_system || message?.is_user || !quote || typeof quote !== 'string' || /[<>{}\n\r]/u.test(quote)
        || typeof raw !== 'string' || !displayed || typeof displayed !== 'string' || displayed === raw
        || !cache || cache.hidden || cache.text !== displayed || cache.src !== hashText(raw)) return quote;
    const needle = unwrap(quote);
    if (!needle || raw.includes('\uFFFC') || displayed.includes('\uFFFC')
        || raw.indexOf(needle) < 0 || raw.indexOf(needle) !== raw.lastIndexOf(needle)) return quote;
    if (String(raw.match(actor)) !== String(displayed.match(actor))) return quote;
    const before = lines(raw);
    const after = lines(displayed);
    const index = before.findIndex(line => line.includes(needle));
    if (index < 0 || before.length !== after.length || before.some((line, i) => (line === '\uFFFC') !== (after[i] === '\uFFFC'))) return quote;
    const result = matchingUnit(before[index], after[index], needle);
    if (!result || result.length > Math.min(240, needle.length * 2 + 16)
        || after[index].indexOf(result) !== after[index].lastIndexOf(result)
        || after.some((line, i) => i !== index && line.includes(result))
        || sentences(result).length !== sentences(needle).length || clauses(result) > clauses(needle)
        || result.includes('?') !== needle.includes('?') || numbers(result) !== numbers(needle)) return quote;
    return result;
}

export function sourcedExcerpt(chat, source, quote) {
    if (!Array.isArray(chat) || !Array.isArray(source) || source.length !== 3) return quote;
    const [index, hash, swipe] = source;
    if (!Number.isSafeInteger(index) || index < 0 || !Number.isSafeInteger(swipe) || swipe < 0) return quote;
    const msg = chat[index];
    if (!msg || (msg.swipe_id ?? 0) !== swipe || msg.extra?.em_tr?.src !== hash) return quote;
    return shownExcerpt(msg, quote);
}
