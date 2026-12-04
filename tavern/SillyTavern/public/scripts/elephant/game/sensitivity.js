const MAX_ZONES = 12;
const MAX_LEVEL = 5;

function zoneName(value) {
    return typeof value === 'string' ? value.trim().toLowerCase().replace(/ё/g, 'е').replace(/\s+/gu, ' ') : '';
}

function cleanQuote(value) {
    return typeof value === 'string' ? value.replace(/<[^>]+>/gu, '').replace(/\s+/gu, ' ').trim() : '';
}

export function mergeSensitivity(...lists) {
    const zones = new Map();
    for (const list of lists) {
        for (const entry of Array.isArray(list) ? list : []) {
            const name = zoneName(entry?.name);
            const level = Math.min(MAX_LEVEL, Math.floor(Number(entry?.level)));
            if (!name || name.length > 32 || !/^[\p{L}\p{M} -]+$/u.test(name) || !(level > 0)) continue;
            const old = zones.get(name);
            if (!old || level > old.level) zones.set(name, { name, level });
        }
    }
    return [...zones.values()].slice(0, MAX_ZONES);
}

export function observeSensitivity(holder, samples, reply) {
    const text = cleanQuote(reply);
    const zones = mergeSensitivity(holder.sensitivity);
    const observations = new Set();
    for (const sample of Array.isArray(samples) ? samples.slice(0, 6) : []) {
        const name = zoneName(sample?.zone_ru);
        const evidence = cleanQuote(sample?.evidence);
        if (sample?.willing !== true || name.length > 32 || !/^[\p{L}\p{M} -]+$/u.test(name)
            || evidence.length < 8 || evidence.length > 400 || !text.includes(evidence) || observations.has(name)) continue;
        observations.add(name);
        const zone = zones.find(item => item.name === name);
        if (zone) zone.level = Math.min(MAX_LEVEL, zone.level + 1);
        else if (zones.length < MAX_ZONES) zones.push({ name, level: 1 });
    }
    holder.sensitivity = zones;
}

export function sensitivityRows(holder) {
    return mergeSensitivity(holder?.sensitivity).map(zone => ({ ...zone, max: MAX_LEVEL }));
}
