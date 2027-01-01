import { hashText } from '../memory/translate.js';
import { buildPlaces, placeKey } from './place-history.js';
import { roadblock, routeWarnings, routeConditions } from './place-memory.js';
import { cannotLeave } from './status.js';
import { cutLimit } from './tempo.js';
import { daylight } from './transition.js';

// This is a proposed route, not a location change. A one-way exit never
// implies a way home, even when the map draws both places close together.
export function journeyTo(atlas, target, ids = atlas.route(target)) {
    const { nodes, current, legTime } = atlas;
    if (current === undefined || !nodes[target] || current === target) return null;
    if (!ids.length) {
        if (!nodes[current].arrivals.has(target)) return null;
        return { path:[nodes[current].label, nodes[target].label], explore:true };
    }
    const legs = ids.slice(1).map((id,i) => legTime(ids[i], id));
    const minutes = legs.every(Boolean) ? legs.reduce((a,b) => a+b, 0) : null;
    return { path:ids.map(id => nodes[id].label), legs, minutes };
}

// Keep long paths short in the input, on mobile and in the two prompts. The
// full path is still available for timing, interruptions and history.
export function routeSteps(path) {
    return path.length <= 6 ? path : [...path.slice(0, 3), '…', ...path.slice(-2)];
}

export function journeyDraft(trip) {
    const target = trip.path.at(-1);
    if (trip.explore) return 'Проверяю, могу ли я вернуться в «' + target + '».';
    if (trip.path.length === 2) return 'Направляюсь в «' + target + '» знакомым путём.';
    return 'Следую по знакомому маршруту: ' + routeSteps(trip.path.slice(1)).map(place => place === '…' ? place : '«' + place + '»').join(' → ') + '.';
}

// A fork is worth showing only if a known intermediate stop has a
// credible obstacle and a different route exists on this very branch.
export function journeyOptions(state, atlas, target) {
    const ids = atlas.route(target);
    const trip = journeyTo(atlas,target,ids);
    const main = { trip, ids };
    if (ids.length < 3 || !state.places?.length) return [main];
    const warnings = new Map();
    for (const row of routeWarnings(state)) {
        const key = placeKey(row.place);
        if (roadblock(row) && !warnings.has(key)) warnings.set(key,row);
    }
    if (!warnings.size) return [main];
    const avoided = new Set(atlas.nodes.filter(n => n.id !== target && n.id !== atlas.current
        && warnings.has(placeKey(n.label))).map(n => n.id));
    const obstacle = ids.find(id => avoided.has(id));
    if (!obstacle) return [main];
    main.warning = warnings.get(placeKey(atlas.nodes[obstacle].label));
    const other = atlas.route(target,avoided);
    if (!other.length) return [main];
    const detour = journeyTo(atlas,target,other);
    // Extremely long routes can have identical abbreviated drafts.
    if (journeyDraft(trip) === journeyDraft(detour)) return [main];
    return [main, {trip:detour, ids:other}];
}

// Only trust the original user line while its translation receipt matches.
// A model can turn a precise 19:00 into "this evening" or spell out a number.
export function playerInput(msg) {
    const original = msg?.extra?.em_tr;
    const valid = msg?.is_user && typeof original?.text === 'string' && original.src === hashText(msg.mes);
    return String((valid ? original.text : msg?.mes) || '').trim();
}

// A draft has no hidden side effects. An edit, a deleted stop or a different
// swipe invalidates the shortcut. Use the original text only for a matching
// outgoing translation and do not scan history for normal chat messages.
export function plannedJourney(current, initial, chat, ui) {
    const msg = chat[ui];
    if (!msg?.is_user || msg.is_system) return null;
    const draft = playerInput(msg);
    if (!/^(?:Направляюсь в «|Проверяю, могу ли я вернуться в «|Следую по знакомому маршруту: «)/u.test(draft)) return null;
    const state = typeof current === 'function' ? current() : current;
    if (!state?.location || state.enc || cannotLeave(state)) return null;
    const atlas = buildPlaces(initial, chat.slice(0, ui), state);
    for (const node of atlas.nodes) {
        if (!draft.endsWith('«' + node.label + '».') && !draft.endsWith('«' + node.label + '» знакомым путём.')) continue;
        for (const {trip} of journeyOptions(state,atlas,node.id)) {
            if (trip && draft === journeyDraft(trip)) return trip;
        }
    }
    return null;
}

export function safePassage(state, trip) {
    const limit = trip && cutLimit(state);
    const clearTime = limit === 1440 || (trip?.minutes > 0 && trip.minutes < limit);
    return Boolean(trip && !trip.explore && !state.enc && !cannotLeave(state)
        && !state.clocks?.some(c => c.kind === 'threat' && c.filled < c.size)
        && !state.play?.window && !state.play?.task && !['tension','choice'].includes(state.tempo?.kind)
        && !['storm','blizzard','sandstorm'].includes(state.weather)
        && clearTime && !routeConditions(state,trip.path).length);
}

export function journeyContext(state, trip) {
    const obstaclesSeen = routeConditions(state,trip.path);
    const limit = cutLimit(state);
    // A long route may be abbreviated in the prompt. Give the narrator a
    // concrete point of reference if an appointment falls on a hidden leg.
    let legAtLimit;
    if (limit > 0 && trip.minutes > limit) {
        let minutes = 0;
        const leg = trip.legs.findIndex(duration => (minutes += duration) > limit);
        if (leg >= 0) legAtLimit = trip.path.slice(leg, leg + 2);
    }
    return JSON.stringify({
        path:routeSteps(trip.path), explore:trip.explore,
        pastMinutes:trip.minutes || undefined, light:daylight(state.time), weather:state.weather,
        stopWithinMinutes:limit < 1440 || trip.minutes > 1440 ? limit : undefined,
        estimatedLegAtLimit:legAtLimit,
        lastSeen:obstaclesSeen.length ? obstaclesSeen : undefined,
    });
}

export function journeyEstimate(state, trip) {
    if (!trip?.minutes) return '';
    const minutes = trip.minutes;
    const duration = [minutes >= 60 && Math.floor(minutes / 60) + ' ч', minutes % 60 && minutes % 60 + ' мин'].filter(Boolean).join(' ');
    const when = Date.parse(state.time + 'Z') + minutes * 60000;
    const limit = cutLimit(state);
    const prefix = 'В пути ≈ ' + duration;
    if (limit > 0 && limit < 1440 && minutes > limit) return prefix + ' · По пути ожидается событие';
    if (!Number.isFinite(when) || minutes > 1440 || !limit) return prefix;
    const arrival = new Date(when).toISOString();
    return prefix + ' · К ' + arrival.slice(11,16) + (arrival.slice(0,10) === state.time.slice(0,10) ? '' : ' завтра');
}
