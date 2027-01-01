import { hashText } from '../memory/translate.js';
import { sourcedExcerpt } from '../memory/excerpt.js';
import { nextPuzzle, puzzleAllowed } from './flow.js';
import { publicText } from './story-memory.js';
import { placeKey } from './place-history.js';

// Only visible evidence can become a clickable clue. Never expose a private NPC plan.
const text = (value, max = 96) => typeof value === 'string' && value.length <= max && !/[<>{}\n\r]/.test(value) ? value.trim() : '';
function accent(value) {
    if (typeof value !== 'string' || !/^#[0-9a-f]{6}$/i.test(value)) return '#efbb79';
    const rgb = value.slice(1).match(/../g).map(pair => parseInt(pair,16));
    // Keep model-selected accents readable against the dark sheet.
    return '#' + rgb.map(c => Math.round(115 + c * 140 / 255).toString(16)).join('');
}

const list = (value, max) => Array.isArray(value) ? value.slice(0, max) : [];
const key = value => value.trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
export const games = {
    terminal:'⌨ Сигнал', ritual:'✧ Руны', search:'⌖ Осмотр', mix:'◒ Рецепт',
    bargain:'◇ Переговоры', room:'▦ Комната', chat:'✉ Переписка', cards:'♠ Карты',
};

// Translate only the excerpt shown to the reader. Actions, story memory,
// quote matching and puzzle checks stay on the original evidence.
export function quoteReader(state,chat) {
    const safe = publicText(state);
    return (quote,source) => {
        if (!safe(quote)) return 'Скрытая деталь';
        const translated = sourcedExcerpt(chat,source,quote);
        return safe(translated) ? translated : quote;
    };
}

export function trimPlaySources(state,chat) {
    const play = state.play;
    if (!play) return;
    const valid = row => {
        if (!row?.source) return true;
        if (!Array.isArray(row.source)) return false;
        const [index,hash,swipe] = row.source;
        const msg = chat[index];
        return msg && !msg.is_system && !msg.is_user && (msg.swipe_id ?? 0) === swipe && hashText(msg.mes) === hash;
    };
    if (!valid(play)) { delete state.play; return; }
    if (Array.isArray(play.props)) play.props = play.props.filter(valid);
    if (Array.isArray(play.news)) play.news = play.news.filter(valid);
}

export function scenePlay(s, report, reply, objects = [], adaptive = true, source) {
    const old = s.play || {};
    const raw = report?.play || {};
    const safe = publicText(s);
    const evidence = value => {
        const quote = text(value, 200);
        return quote.length >= 4 && safe(quote) && reply.includes(quote) ? quote : '';
    };
    const recent = old.scene === s.scene && placeKey(old.place) === placeKey(s.location);
    const play = s.play = { scene:s.scene, place:s.location, props:recent ? (old.props || []).filter(p => safe(p.quote) && s.turn - p.turn <= 5) : [],
        news:(old.news || []).filter(row => row.until >= s.turn && safe(row.quote)), turn:s.turn };
    if (source) play.source = source;
    for (const row of list(raw.news, 3)) {
        const quote = evidence(row?.quote);
        const place = text(row?.place, 60);
        if (!quote) continue;
        const id = place && placeKey(quote).includes(placeKey(place)) ? place : '';
        play.news = [...play.news.filter(item => item.quote !== quote), { quote, place:id, until:s.turn + 6, source }].slice(-6);
    }
    play.pacing = nextPuzzle(old, s.turn, adaptive);
    if (s.enc) return;
    // A suggested line belongs to one present speaker and one visible beat.
    const present = Object.values(s.npcs || {}).filter(n => n.present);
    const topics = [];
    for (const row of list(raw.topics, 6)) {
        const name = key(text(row?.who, 100));
        const quote = evidence(row?.quote);
        const line = text(row?.line, 145);
        const matches = present.filter(n => key(n.name) === name);
        const person = matches[0];
        if (!name || matches.length !== 1 || person.court?.pause || !quote || !safe(line)
            || !key(line) || /^[/!]/.test(line) || topics.some(t => key(t.line) === key(line))) continue;
        if (present.length > 1 && !(' ' + key(quote) + ' ').includes(' ' + name + ' ')) continue;
        if (topics.filter(t => t.who === person.name).length < 2) topics.push({ who:person.name, line, quote });
    }
    if (topics.length) play.topics = topics;
    const removed = new Set();
    for (const change of list(raw.props, 4)) {
        const name = key(text(change?.name));
        const quote = evidence(change?.quote);
        const item = play.props.find(p => key(p.name) === name);
        if (!name || !quote || !key(quote).includes(name)) continue;
        if (change.removed === true) {
            removed.add(name);
            play.props = play.props.filter(p => p !== item);
        } else if (item) Object.assign(item, { quote, turn:s.turn, source });
    }
    for (const item of objects) {
        const name = key(item.name);
        if (removed.has(name)) continue;
        const fact = list(raw.props, 4).find(p => key(text(p?.name)) === name && evidence(p.quote)
            && key(p.quote).includes(key(item.quote)));
        if (fact?.removed === true || !safe(item.name) || !safe(item.quote) || !safe(item.excerpt)) continue;
        const prior = play.props.find(p => key(p.name) === name);
        const quote = fact?.quote || item.excerpt || prior?.quote || item.quote;
        const receipt = quote === prior?.quote && !reply.includes(quote) ? prior.source : source;
        play.props = [...play.props.filter(p => p !== prior), { name:item.name, quote, turn:s.turn, source:receipt }].slice(-8);
    }
    const w = raw.window;
    const actions = [...new Set(list(w?.actions, 3).map(a => text(a)).filter(a => a && safe(a)))];
    if (evidence(w?.quote) && actions.length) play.window = { quote:w.quote, actions };
    const clue = evidence(raw.tell);
    if (clue && (s.skills?.insight ?? 1) >= 2) play.tell = clue;
    const task = raw.task;
    const title = text(task?.title, 48);
    const steps = list(task?.steps, 5).map(a => text(a, 42)).filter(Boolean);
    if (title && puzzleAllowed(play.pacing, task?.kind, s.turn) && safe(title) && steps.every(safe) && evidence(task?.quote) && typeof task.kind === 'string' && Object.hasOwn(games, task.kind) && new Set(steps).size === steps.length && steps.length >= 3) {
        play.task = { title, quote:task.quote, kind:task.kind, steps, accent:accent(task.accent) };
        if (['search','room','chat'].includes(task.kind)) {
            play.task.excerpts = steps.map((step,i) => {
                const quote = evidence(task.excerpts?.[i]);
                return quote && key(quote).includes(key(step)) ? quote : '';
            });
        }
        if (task.kind === 'bargain') {
            play.task.offers = list(task.offers,3).map(a => text(a,60)).filter(a => a && safe(a));
        }
    }
}

export function playContext(s) {
    const play = s.play;
    if (!play) return '';
    return JSON.stringify({ objects:play.props?.map(p => [p.name,p.quote]), opening:play.window?.quote,
        heard:play.news?.map(row => row.quote).slice(-3), result:play.result });
}

// A puzzle result is committed only on sending its matching draft. A swipe can replay it.
export function resolveTask(task, order) {
    if (!Array.isArray(task?.steps) || task.steps.length < 3 || task.steps.length > 5) return null;
    if (task.kind === 'cards') {
        if (!Array.isArray(order) || ![1,2].includes(order.length) || !order.every(Number.isInteger)
            || order[0] < 0 || order[0] >= task.steps.length || order[1] < 0 || order[1] > 2) return null;
        const move = task.title + ' — ' + task.steps[order[0]];
        if (order.length === 1) return { action:move, draft:'*' + move + '.*', draw:true };
        // Already prepared drafts in older saves included a narrative stake.
        const action = move + ', риск ' + ['малый','средний','высокий'][order[1]];
        return { action, draft:'*' + action + '.*', risk:order[1] };
    }
    if (!['mix','terminal','ritual'].includes(task.kind) || !Array.isArray(order) || order.length !== task.steps.length || new Set(order).size !== order.length
        || !order.every(i => Number.isInteger(i) && i >= 0 && i < task.steps.length)) return null;
    const success = order.every((n,i) => n === i);
    const action = task.title + ' — ' + order.map(i => task.steps[i]).join(' → ');
    return { success, action, draft:'*' + action + '.*' };
}

export function commitTask(state, message, random = Math.random) {
    const play = state.play;
    const result = resolveTask(play?.task, play?.order);
    if (!result || play.turn !== state.turn || message.trim() !== result.draft || state.enc) return false;
    if (result.draw || result.risk != null) {
        // Draw only at send time. No stake is debited or credited from prose.
        const draw = () => Math.min(13, 1 + Math.floor(random() * 13));
        const player = draw(), rival = draw();
        play.result = { action:result.action, player, rival, ...(result.risk != null ? { risk:result.risk } : {}),
            outcome:player === rival ? 'tie' : player > rival ? 'win' : 'loss' };
    } else play.result = { action:result.action, sequenceCorrect:result.success };
    play.result.kind = play.task.kind;
    delete play.task;
    delete play.order;
    return true;
}

export function recall(n) {
    return [...new Set([...(n.deeds || []), ...(n.diary || []).map(d => d.ru || d.en)].filter(Boolean))].reverse().slice(0, 20);
}

export function approaches(n, play = {}) {
    if (n.court?.pause) return [['Сменить тему', 'Принимаю ответ и меняю тему.']];
    return (play.topics || []).filter(t => t.who === n.name).slice(0, 2).map(t => [t.line, t.line]);
}

export function relevantMemory(memories, context) {
    const words = s => new Set(key(s).split(' ').filter(w => w.length >= 5).map(w => w.slice(0, 5)));
    const terms = words(context);
    let score = 0, match = '';
    for (const memory of memories) {
        const count = [...words(memory)].filter(w => terms.has(w)).length;
        if (count > score) { score = count; match = memory; }
    }
    return match;
}

// One evidenced response per person per turn. A refusal needs a new, unsolicited invitation.
export function court(n, input, s, reply, restricted, present = []) {
    const signal = input?.bond;
    const quote = text(signal?.quote, 200);
    if (!quote || quote.length < 4 || !reply.includes(quote)
        || !['support','mutual','invite','pause','pressure'].includes(signal.kind)) return;
    // With multiple speakers an unlabelled line cannot identify who reciprocated.
    // Accept a single unambiguous name or alias. Withdrawal always takes priority.
    if (present.length > 1 && !['pause','pressure'].includes(signal.kind)) {
        const words = ' ' + key(quote) + ' ';
        const named = present.filter(person => [person.name, ...(person.aliases || [])]
            .some(name => key(name) && words.includes(' ' + key(name) + ' ')));
        if (named.length !== 1 || named[0] !== n) return;
    }
    const c = n.court ??= { moments:[] };
    const objection = text(signal.concern, 130);
    if (objection && quote.includes(objection)) c.concern = objection;
    if (['pause','pressure'].includes(signal.kind)) {
        c.pause = true;
        c.pauseAt = s.turn;
        c.mutual = false;
        delete c.invite;
        return;
    }
    if (!n.present || restricted || c.pauseAt === s.turn || c.last === s.turn || c.moments.some(m => key(m.quote) === key(quote))) return;
    if (c.pause && signal.kind !== 'invite') return;
    c.last = s.turn;
    c.moments = [...c.moments, { quote, turn:s.turn, kind:signal.kind }].slice(-8);
    if (signal.kind !== 'support') c.mutual = true;
    if (signal.kind === 'invite') {
        c.pause = false;
        delete c.concern;
        c.invite = { scene:s.scene, turn:s.turn };
    }
}

export function bondLimit(n, opts) {
    const c = n.court;
    if (c?.pause) return 0;
    const count = c?.moments?.length || 0;
    if (!c?.mutual || count < 2) return 1;
    const invited = c.invite && c.invite.scene === opts.scene && c.invite.turn <= opts.turn && opts.turn - c.invite.turn <= 2;
    return Math.min(invited ? 8 : 2, count + (opts.pace === 'fast' ? 1 : 0));
}

// Only commitments already made known to the player can appear as reminders.
// Recompute them from the branch snapshot. No notifications based on hidden plans.
export function calendar(state) {
    const safe = publicText(state);
    const rows = [];
    for (const n of Object.values(state.npcs || {})) {
        const p = n.plan;
        if (!p?.known || !p.dueAt || p.completedAt || p.blocked) continue;
        const minutes = (Date.parse(p.dueAt + 'Z') - Date.parse(state.time + 'Z')) / 60000;
        const quote = [n.name, p.step].filter(Boolean).join(' · ');
        if (!Number.isFinite(minutes) || minutes < 0 || !safe(quote)) continue;
        rows.push({ quote, minutes, at:p.dueAt, place:p.destination && safe(p.destination) ? p.destination : '' });
    }
    return rows.sort((a,b) => a.minutes - b.minutes).slice(0, 6);
}

export function sharedDebts(s, n) {
    const id = Object.keys(s.npcs).find(k => s.npcs[k] === n);
    return (s.obligations || []).filter(row => row.status === 'open' &&
        ((row.from === id && row.to === '@player') || (row.to === id && row.from === '@player'))).slice(-4);
}
