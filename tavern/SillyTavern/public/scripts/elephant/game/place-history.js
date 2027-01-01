import { hashText } from '../memory/translate.js';

const verified = (message, record) => !record?.replyStamp || record.replyStamp === hashText(message?.mes || '');
const labelOf = location => typeof location === 'string' ? location.trim().replace(/\s+/gu, ' ') : '';
export const placeKey = location => labelOf(location).normalize('NFC').toLowerCase().replace(/ё/gu, 'е');

// Rebuild from the active swipes. Waiting at a stop must not count towards
// the next leg. A journey across several stops is not a new direct shortcut.
function* arrivals(initial, chat, state) {
    let last = '';
    let departed;
    let gap = false;
    for (let i = -1; i <= chat.length; i++) {
        const record = chat[i]?.extra?.elephant_game;
        const snapshot = i < 0 ? initial : i === chat.length ? state : record?.state;
        if (!verified(chat[i],record)) {
            // An edit breaks both adjacent legs. Do not join the two
            // remaining locations or count the revoked destination as visited.
            gap = true;
            departed = undefined;
            continue;
        }
        const label = labelOf(snapshot?.location);
        if (!label) continue;
        const key = placeKey(label);
        const now = snapshot.time ? Date.parse(snapshot.time + 'Z') : NaN;
        const minutes = (now - departed) / 60000;
        departed = now;
        const linked = !gap;
        gap = false;
        if (key === last) continue;
        const pass = snapshot.passage;
        if (linked && Array.isArray(pass?.via) && pass.via.length && placeKey(pass.from) === last && placeKey(pass.to) === key) {
            for (const stop of pass.via) if (placeKey(stop)) yield { label:labelOf(stop), linked:true };
            yield { label, linked:true };
        } else {
            const rested = Array.isArray(record?.notes) && record.notes.some(n => n?.kind === 'stress' && n.why === 'Отдых');
            yield { label, linked:linked && !pass?.via?.length, minutes:rested ? NaN : minutes };
        }
        last = key;
    }
}

export function* placeVisits(initial, chat, state) {
    for (const { label } of arrivals(initial, chat, state)) yield label;
}

export function hasVisited(initial, chat, place) {
    const key = placeKey(place);
    if (!key) return false;
    for (const label of placeVisits(initial,chat)) if (placeKey(label) === key) return true;
    return false;
}

export function hasExit(initial, chat, state) {
    const current = placeKey(state.location);
    if (!current) return false;
    // Called on every HUD refresh. Verify only candidates in another place.
    const elsewhere = snapshot => {
        const key = placeKey(snapshot?.location);
        return key && key !== current;
    };
    return Boolean(elsewhere(initial)) || chat.some(msg => {
        const record = msg?.extra?.elephant_game;
        return elsewhere(record?.state) && verified(msg,record);
    });
}

// A reverse traversal is a hypothesis until the player has actually made it.
export function buildPlaces(initial, chat, state) {
    const places = new Map();
    const times = new Map();
    let previous;
    for (const { label, linked, minutes } of arrivals(initial, chat, state)) {
        const key = placeKey(label);
        if (!places.has(key)) places.set(key, { id: String(places.size), label, visits: 0, exits: new Set(), arrivals: new Set() });
        const here = places.get(key);
        here.visits++;
        if (previous && linked) {
            previous.exits.add(here.id);
            here.arrivals.add(previous.id);
            if (Number.isInteger(minutes) && minutes > 0 && minutes <= 1440) {
                const edge = previous.id + '-' + here.id;
                times.set(edge, [...(times.get(edge) || []).slice(-2), minutes]);
            }
        }
        previous = here;
    }
    const current = places.get(placeKey(state.location))?.id;
    const nodes = [...places.values()];
    function routesAvoiding(avoid) {
        const parents = new Map();
        if (current === undefined) return parents;
        const queue = [current];
        parents.set(current, null);
        for (const id of queue) {
            for (const to of nodes[id].exits) {
                if (parents.has(to) || avoid?.has(to)) continue;
                parents.set(to, id);
                queue.push(to);
            }
        }
        return parents;
    }
    const normal = routesAvoiding();
    function route(to, avoid) {
        const parents = avoid?.size ? routesAvoiding(avoid) : normal;
        if (!parents.has(to)) return [];
        const path = [];
        for (let at = to; at !== null; at = parents.get(at)) path.push(at);
        return path.reverse();
    }
    // A long stopover or a single unusual trip should not set the pace forever.
    function legTime(from, to) {
        const samples = times.get(from + '-' + to);
        if (!samples) return null;
        if (samples.length < 3) return samples.at(-1);
        return [...samples].sort((a,b) => a - b)[1];
    }
    return { current, nodes, route, legTime };
}

// A compact winding path in discovery order keeps long linear journeys adjacent.
// Route shortcuts around the rectangles via gutters, even for cyclic graphs.
export function gridLayout(count, width, height) {
    const columns = Math.max(1, Math.ceil(Math.sqrt(count * (height + 44) / (width + 44))));
    const stride = width + 44;
    const pitch = height + 44;
    const positions = Array.from({ length:count }, (_, i) => {
        const row = Math.floor(i / columns);
        const col = row % 2 ? columns - 1 - i % columns : i % columns;
        return { x:(col + .5) * stride, y:(row + .5) * pitch };
    });
    function link(from, to) {
        const a = positions[from], b = positions[to];
        const dx = Math.sign(b.x - a.x), dy = Math.sign(b.y - a.y);
        if (!dy && Math.abs(b.x - a.x) === stride) return [
            { x:a.x + dx * width / 2, y:a.y }, { x:b.x - dx * width / 2, y:b.y },
        ];
        if (!dx && Math.abs(b.y - a.y) === pitch) return [
            { x:a.x, y:a.y + dy * height / 2 }, { x:b.x, y:b.y - dy * height / 2 },
        ];
        const lx = a.x + (dx || 1) * (width / 2 + 19);
        const ly = b.y - (dy || 1) * (height / 2 + 19);
        return [
            { x:a.x + (dx || 1) * width / 2, y:a.y }, { x:lx, y:a.y },
            { x:lx, y:ly }, { x:b.x, y:ly }, { x:b.x, y:b.y - (dy || 1) * height / 2 },
        ];
    }
    return { positions, link, width:columns * stride, height:Math.ceil(count / columns) * pitch };
}
