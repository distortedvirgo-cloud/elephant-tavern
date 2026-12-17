import { visibleText } from '../stage/visible.js';
// The tracker supplies observations only. Branches, pressure and outcomes belong to the save.
import { render } from './prompts.js';

export const routes = {
    mask: ['Двойная жизнь', 'Личный ритуал за безупречной публичной маской', 'Свой тайный язык', 'Маски сброшены'],
    wager: ['Запретное пари', 'У каждой победы есть оговорённая цена', 'Вечный реванш', 'Долг погашен'],
    triangle: ['Третий лишний', 'Два обещания начинают мешать друг другу', 'Хрупкое перемирие', 'Открытый выбор'],
    fixation: ['Только для меня', 'Особый знак внимания становится требованием исключительности', 'На двоих', 'Без монополии'],
};
const shifts = {
    mask: [0, 0, 6], wager: [0, 0, 3], triangle: [22, 4, 9], fixation: [10, 0, 5],
    slight: [0, 21, 6], doubt: [0, 3, 19], reassure: [-12, -6, -15], repair: [-5, -24, -9],
    betray: [10, 30, 25], commit: [-9, -4, -7], reveal: [-4, 0, -12], leave: [0, 8, 0],
};
export const feelings = { jealousy: 'Ревность', hurt: 'Обида', suspicion: 'Подозрительность' };
export const hazards = { sound: 'Слышимость', sight: 'Открытый обзор', camera: 'Камера', return: 'Кто-то может вернуться' };
export const phases = ['Завязка', 'Развилка', 'Выбор сделан', 'Финал'];
const clamp = x => Math.max(0, Math.min(100, x));
export function evidenced(text, quote) {
    return typeof quote === 'string' && quote.length <= 200 && (quote.match(/[\p{L}\p{N}]+/gu)?.length || 0) >= 2
        && visibleText(text).includes(quote);
}

function advance(n, beat, player, turn, notes) {
    const k = beat.kind;
    const m = n.tension ??= {};
    if (m.turn === turn || m.history?.includes(beat.quote)) return;
    const r = n.route;
    const choice = ['commit', 'reveal', 'leave'].includes(k);
    if (choice && (!r || r.phase < 1 || r.phase === 3 || !evidenced(player, beat.player))) return;
    m.turn = turn;
    m.history = [...(m.history || []), beat.quote].slice(-10);
    for (const [i, id] of Object.keys(feelings).entries()) m[id] = clamp((m[id] || 0) + shifts[k][i]);
    if (r?.phase === 3) return;
    const seed = Object.hasOwn(routes, k);
    const old = r?.phase;
    // A competing thread can take over only before the player's commitment.
    if (seed && (!r || (r.phase < 2 && r.id !== k))) {
        n.route = { id: k, phase: 0 };
    } else if (seed && r.phase === 0) r.phase = 1;
    else if (choice && k === 'leave') Object.assign(r, { phase: 3, end: 'Разрыв' });
    else if (choice && r.phase === 1) Object.assign(r, { phase: 2, choice: k });
    else if (r?.phase === 2) {
        const bitter = m.hurt >= 50 || m.suspicion >= 65;
        if (k === 'betray' && bitter) Object.assign(r, { phase: 3, end: 'Разбитое обещание' });
        else if (k === 'repair' && !bitter && n.trust >= 20) Object.assign(r, { phase: 3, end: routes[r.id][2] });
        else if (k === 'reveal' && r.choice === 'commit') Object.assign(r, { phase: 3, end: routes[r.id][3] });
        else if (k === 'commit' && r.choice === 'reveal') Object.assign(r, { phase: 3, end: routes[r.id][2] });
    }
    const now = n.route;
    if (now && (old !== now.phase || now !== r)) {
        now.log = [...(now.log || []), { turn, quote: beat.quote }];
        notes.push({ kind: 'route', name: n.name, text: routes[now.id][0] + ' · ' + (now.end || phases[now.phase]) });
    }
}

export function updateDrama(s, report, reply, player, find, notes, random, expected) {
    for (const beat of (Array.isArray(report.beats) ? report.beats : []).slice(0, 4)) {
        if (typeof beat?.kind !== 'string' || !Object.hasOwn(shifts, beat.kind) || !evidenced(reply, beat.quote)) continue;
        const n = typeof beat.name === 'string' && find(beat.name);
        if (n?.present && n.seen === s.turn) advance(n, beat, player, s.turn, notes);
    }
    const h = report.exposure;
    const prev = s.exposure;
    delete s.exposure;
    if (s.enc?.kind === 'combat' || !evidenced(reply, h?.quote) || !Array.isArray(h.sources)) return;
    const sources = Object.keys(hazards).filter(k => h.sources.includes(k));
    if (!sources.length) return;
    if (!sources.includes('return') && expected()) sources.push('return');
    const same = prev && prev.turn === s.turn - 1 && prev.scene === s.scene && prev.place === s.location;
    const count = same ? Math.min(5, prev.count + 1) : 1;
    const chance = same && prev.hit ? 0 : Math.min(80, 14 * sources.length + 9 * (count - 1));
    const hit = chance > 0 && random() * 100 < chance;
    s.exposure = { turn: s.turn, scene: s.scene, place: s.location, count, sources, chance, hit };
    if (hit || !same) notes.push({ kind: 'risk', text: sources.map(k => hazards[k]).join(' · '), chance, hit });
}

export function dramaPrompt(s) {
    const cast = Object.values(s.npcs).filter(n => n.present && n.tension).slice(0, 6).map(n => ({
        name: n.name, ...Object.fromEntries(Object.keys(feelings).map(id => [id, n.tension[id]])),
        route: n.route?.id, phase: n.route && phases[n.route.phase], choice: n.route?.choice, ending: n.route?.end,
    }));
    const h = s.exposure && s.exposure.turn === s.turn && s.exposure.place === s.location ? s.exposure : null;
    if (!cast.length && !h) return s.enc || !Object.values(s.npcs).some(n => n.present && n.attraction >= 25) ? '' : render('route_seed');
    return render('route_voice', { cast: JSON.stringify(cast), danger: h ? JSON.stringify({ sources: h.sources, nearMiss: h.hit }) : 'none' });
}
