import { displayedMessage } from './background.js';
import { isOutOfCharacter } from '../game/portrayal.js';
import { publicText } from '../game/story-memory.js';
import { hasCyrillic } from '../memory/translate.js';
import { visibleText } from '../stage/visible.js';

const prose = value => visibleText(String(value || '').replace(/<(style|script|template)\b[^>]*>[^]*?(?:<\/\1\s*>|$)/giu,''))
    .replace(/\[\s*🕐[^\]]*\]/gu,'').trim();
const plain = value => value.normalize('NFKC').replace(/[*_~\x60\u200B-\u200F\uFEFF]/gu,'').trim();
const key = value => plain(value).toLowerCase().replace(/ё/gu,'е').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
function outOfStory(line) {
    const text = plain(line);
    return isOutOfCharacter(text) || text.startsWith('/') || /(?:\n|[([])\s*(?:ooc|вне роли)\s*[:：–—-]/iu.test(text);
}

// A helper only needs the last few visible exchanges. Keep the whole question
// and its replies together so an unlabelled answer to OOC stays out, too.
export function ideaWindow(c) {
    const { chat, name1, name2 } = c;
    const end = chat.length;
    const last = chat[end - 1];
    if (!last || last.is_user || last.is_system) return null;
    const rows = [], pending = [], guards = [];
    let snapshot;
    for (let i=end-1; i>=Math.max(0,end-32) && rows.length<6; i--) {
        const msg = chat[i];
        if (!msg) continue;
        const { mes, swipe_id:swipe, name, is_user:user, is_system:system } = msg;
        const { display_text:shown, em_tr:tr, elephant_game:record, elephantAbilityReceipt:receipt } = msg.extra || {};
        const hidden = tr?.hidden, source = tr?.src, state = record?.state;
        snapshot ??= state;
        guards.push(() => chat[i] === msg && msg.mes === mes && msg.swipe_id === swipe && msg.name === name
            && msg.is_user === user && msg.is_system === system && msg.extra?.display_text === shown
            && msg.extra?.em_tr?.hidden === hidden && msg.extra?.em_tr?.src === source
            && msg.extra?.elephant_game?.state === state && msg.extra?.elephantAbilityReceipt === receipt);
        if (system || receipt || !mes) continue;
        const original = prose(mes);
        const displayed = displayedMessage(msg);
        const text = displayed === mes ? original : prose(displayed);
        const row = { msg, name, text, original };
        const ooc = outOfStory(original) || outOfStory(text);
        if (user) {
            if (!ooc) rows.push(...pending, row);
            pending.length = 0;
        } else if (!ooc && /[\p{L}\p{N}]/u.test(text)) pending.push(row);
    }
    if (end <= 32) rows.push(...pending);
    if (rows[0]?.msg !== last) return null;
    const privacy = JSON.stringify(snapshot?.secrets);
    const current = context => context.chat === chat && chat.length === end && context.name1 === name1 && context.name2 === name2
        && guards.every(check => check()) && JSON.stringify(snapshot?.secrets) === privacy;
    return { rows:rows.slice(0,6).reverse(), current, snapshot, name1, name2 };
}

// Test both sides of a translation before taking excerpts. A translated
// paraphrase of a private line may not contain any of its original literals.
export function ideaVariables(source, state, energy) {
    const safe = publicText(state || source.snapshot);
    const label = value => {
        const text = typeof value === 'string' ? prose(value).replace(/\s+/gu,' ') : '';
        return safe(text) ? text.slice(0,80) : '';
    };
    const messages = [];
    for (const row of source.rows) {
        if (!safe(row.original) || !safe(row.text)) {
            if (row === source.rows.at(-1)) return null;
            continue;
        }
        messages.push((label(row.name) || (row.msg.is_user ? 'Player' : 'Narrator')) + ': ' + row.text.slice(-1000));
    }
    // Never pass the narrator's memory card, NPC stats, private plans or diary
    // to the suggestion model. These fields are already visible to the player.
    let game = '';
    let scene = '';
    if (state) {
        const opening = state.play?.window?.quote;
        const at = [label(state.time), label(state.location)].filter(Boolean);
        if (at.length) scene = 'Current scene: ' + at.join(' · ') + '\n';
        const facts = {
            harm:Number.isFinite(state.harm) ? state.harm : undefined, energy,
            items:state.items?.slice(-5).map(label).filter(Boolean),
            goals:state.goals?.filter(g => g.status === 'active').slice(-2).map(g => label(g.title)).filter(Boolean),
            conditions:state.statuses?.slice(0,8).map(s => label(s.name || s.id)).filter(Boolean),
            encounter:label(state.enc?.kind) || undefined,
            opening:typeof opening === 'string' && source.rows.at(-1).text.includes(opening) ? label(opening) : undefined,
        };
        game = 'Visible game state: ' + JSON.stringify(facts);
    }
    return { state:scene, messages:messages.join('\n\n'), user:label(source.name1) || 'Player', char:label(source.name2) || 'Narrator', game };
}

export function parseIdeas(output, state) {
    const raw = String(output).match(/\{[\s\S]*\}/u)?.[0];
    let entries;
    try { entries = JSON.parse(raw)?.options; } catch { return []; }
    if (!Array.isArray(entries)) return [];
    const safe = publicText(state);
    const seen = new Set(), result = [];
    for (const entry of entries) {
        const lines = [entry?.ru,entry?.en].filter(v => v != null && v !== '');
        if (!lines.length || !lines.every(line => typeof line === 'string' && line.length <= 420
            && !/[<>{}\u0000-\u001f]/u.test(line) && !outOfStory(line) && safe(line))) continue;
        const keys = lines.map(key).filter(Boolean);
        if (!keys.length || keys.some(k => seen.has(k))) continue;
        keys.forEach(k => seen.add(k));
        const tone = ['bold','careful','unexpected'].includes(entry.tone) ? entry.tone : '';
        result.push({ tone, ru:entry.ru?.trim() || '', en:entry.en?.trim() || '' });
        if (result.length === 3) break;
    }
    return result;
}

// Show and edit what the reader sees. With a bilingual pair a direct send
// can use the story language without translating the suggestion a second time.
export function ideaLine(option, last, game, send = false) {
    const ru = game || hasCyrillic(send ? last?.mes : displayedMessage(last));
    return ru ? option.ru || option.en : option.en || option.ru;
}
