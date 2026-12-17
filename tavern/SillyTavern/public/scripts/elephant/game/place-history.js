const labelOf = location => typeof location === 'string' ? location.trim().replace(/\s+/gu, ' ') : '';
export const placeKey = location => labelOf(location).normalize('NFC').toLowerCase().replace(/ё/gu, 'е');

// Only the active swipe contributes a location to the current chat branch.
export function* placeVisits(initial, chat, state) {
    let last = '';
    for (let i = -1; i <= chat.length; i++) {
        const snapshot = i < 0 ? initial : i === chat.length ? state : chat[i]?.extra?.elephant_game?.state;
        const label = labelOf(snapshot?.location);
        const key = placeKey(label);
        if (!key || key === last) continue;
        last = key;
        yield label;
    }
}

export function hasExit(initial, chat, state) {
    const current = placeKey(state.location);
    if (!current) return false;
    for (const label of placeVisits(initial, chat, state)) {
        if (placeKey(label) !== current) return true;
    }
    return false;
}

// A reverse traversal is a hypothesis until the player has actually made it.
export function buildPlaces(initial, chat, state) {
    const places = new Map();
    let previous;
    for (const label of placeVisits(initial, chat, state)) {
        const key = placeKey(label);
        if (!places.has(key)) places.set(key, { id: String(places.size), label, visits: 0, exits: new Set(), arrivals: new Set() });
        const here = places.get(key);
        here.visits++;
        if (previous) {
            previous.exits.add(here.id);
            here.arrivals.add(previous.id);
        }
        previous = here;
    }
    const current = places.get(placeKey(state.location))?.id;
    const nodes = [...places.values()];
    const parents = new Map();
    if (current !== undefined) {
        const queue = [current];
        parents.set(current, null);
        for (const id of queue) {
            for (const to of nodes[id].exits) {
                if (parents.has(to)) continue;
                parents.set(to, id);
                queue.push(to);
            }
        }
    }
    function route(to) {
        if (!parents.has(to)) return [];
        const path = [];
        for (let at = to; at !== null; at = parents.get(at)) path.push(at);
        return path.reverse();
    }
    return { current, nodes, route };
}
