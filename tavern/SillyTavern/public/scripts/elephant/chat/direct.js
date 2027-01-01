import { secretRedactor } from '../game/story-memory.js';
import { visibleText } from '../stage/visible.js';
import { displayedMessage } from './background.js';

const normalize = value => String(value ?? '').replace(/\s+/gu, ' ').trim();
const key = value => normalize(value).toLowerCase().replace(/[^\p{L}\d]+/gu, ' ').trim();
const clean = value => typeof value === 'string' && value.length <= 260 && !/[<>{}\r\n\u0000-\u001f]/u.test(value)
    && !/^\s*\//u.test(value) && key(value).length > 0;
const plain = value => normalize(visibleText(value).replace(/[*_~`]/gu,''));
const ooc = /^\s*(?:(?:[([]\s*)?(?:ooc|вне роли)\s*(?:[\])]|[:：\-–—])|\(\()/iu;

// Only text the player can actually read can become a clue. Never use a
// narrator's hidden draft, system text, internal NPC notes or a generated label.
export function readable(message) {
    if (!message || message.is_user || message.is_system || message.extra?.elephantAbilityReceipt || ooc.test(plain(message.mes))) return '';
    const line = plain(displayedMessage(message));
    return ooc.test(line) ? '' : line;
}

export function observable(state, message, quote) {
    const line = normalize(quote);
    if (!clean(line) || !readable(message).includes(plain(line))) return '';
    const redact = secretRedactor(state);
    return !redact || redact(line) === line ? line : '';
}

export function publicPair(state, clue, now, settings) {
    if (!state || !clue?.raw || settings?.effects === false || settings?.storyArt === false
        || settings?.separateVoices === false || !(clue.message?.extra?.elephant_game?.state?.skills?.insight >= 2)) return false;
    return [[clue.earlier,clue.before,clue.raw.before],[clue.message,now,clue.raw.now]].every(([message,shown,original]) =>
        observable(state,message,shown) && observable(state,{ ...message, extra:null },original));
}

export function sentenceAt(text, offset) {
    const start = Math.max(0, Math.min(text.length,offset));
    let left = 0;
    let right = text.length;
    for (const boundary of text.matchAll(/[.?!…]+[»"'”)]*\s+|\n+/gu)) {
        const end = boundary.index + boundary[0].length;
        if (end > start) { right = end; break; }
        left = end;
    }
    if (right-left > 240) {
        const from = Math.max(left, Math.min(start-110,right-240));
        const until = Math.min(right,from+240);
        const firstSpace = text.indexOf(' ',from);
        const lastSpace = text.lastIndexOf(' ',until);
        if (from > left) left = firstSpace >= from && firstSpace < start ? firstSpace+1 : from;
        if (until < right) right = lastSpace > start ? lastSpace : until;
    }
    return normalize(text.slice(left,right));
}

// Read text nodes without changing rich text, speaker labels or swipe data.
// Hidden display prefixes must not become part of the player's quote.
export function heldText(target, x, y) {
    const block = target.closest('p, li, blockquote, .et-voice, .et-narration, .mes_text');
    if (!block?.closest('.mes_text') || target.closest('code, pre, .et-speaker, .et-object-bar, [aria-hidden=true]')) return '';
    const selected = document.getSelection();
    if (selected && !selected.isCollapsed && block.contains(selected.anchorNode) && block.contains(selected.focusNode)) {
        const range = selected.getRangeAt(0);
        if (Array.from(range.getClientRects()).some(r => r.left <= x && x <= r.right && r.top <= y && y <= r.bottom)) {
            return normalize(selected.toString());
        }
    }
    const caret = document.caretPositionFromPoint?.(x,y);
    const range = !caret && document.caretRangeFromPoint?.(x,y);
    const node = caret?.offsetNode ?? range?.startContainer;
    if (!node || !block.contains(node)) return '';
    const walker = document.createTreeWalker(block,NodeFilter.SHOW_TEXT);
    let text = '', offset = -1;
    for (let part; (part = walker.nextNode());) {
        if (part.parentElement.closest('[hidden],[aria-hidden=true],.et-speaker,.et-object-bar,.eg-tracker-hidden,style,script')) continue;
        if (part === node) offset = text.length + (caret?.offset ?? range.startOffset);
        text += part.data;
    }
    return offset >= 0 ? sentenceAt(text,offset) : '';
}

// One explicit, session-local bookmark. Its guard checks the source message
// again on each use, even when a chat was edited while a picker was open.
let pinned;
export function pinQuote(quote, valid) {
    pinned = quote && valid?.() ? { quote, valid } : null;
}
export function savedQuote() {
    if (pinned && !pinned.valid()) pinned = null;
    return pinned?.quote || '';
}

export function materials(state, { source = '', scenes = [], objects = true } = {}) {
    const redact = secretRedactor(state);
    const rows = [];
    const seen = new Set([key(source)]);
    const add = (type,line) => {
        if (!clean(line) || seen.has(key(line)) || (redact && redact(line) !== line)) return;
        rows.push({ type, line });
        seen.add(key(line));
    };
    add('saved', savedQuote());
    for (const name of state.items || []) add('item',name);
    const play = state.play || {};
    const quotes = [play.tell, play.task?.quote, ...(objects ? (play.props || []).map(p => p.quote) : []), ...(play.news || []).map(p => p.quote)];
    for (const q of quotes) {
        if (clean(q) && scenes.some(line => line.includes(plain(q)))) add('detail',q);
    }
    return rows;
}

export function compareLine(a,b) {
    if (!clean(a) || !clean(b) || key(a) === key(b)) return '';
    return '*Сопоставляю две детали — «' + a + '» и «' + b + '». Ищу связь или противоречие между ними.*';
}

export function canPresent(state,name) {
    return !!state && !state.enc && clean(name) && Object.values(state.npcs || {}).some(n => n.present && n.name === name);
}

export function showLine(state, name, row) {
    if (!canPresent(state,name) || !clean(row?.line)) return '';
    if (row.type === 'item') {
        if (!state.items?.includes(row.line)) return '';
        return '«' + name + ', взгляни». *Показываю вещь «' + row.line + '», оставляя её у себя.*';
    }
    return '«' + name + ', как ты это объяснишь?» *Указываю на деталь — «' + row.line + '».*';
}
