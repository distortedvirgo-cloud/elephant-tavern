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
