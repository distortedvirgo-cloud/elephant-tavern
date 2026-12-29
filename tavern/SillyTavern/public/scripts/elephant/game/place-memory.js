import { placeKey } from './place-history.js';
import { secretRedactor } from './story-memory.js';
import { hashText } from '../memory/translate.js';

// Keep local observations on the branch. They are not portable inventory or
// facts known to every NPC. Each observation has a visible, revocable source.
const text = (s, max) => typeof s === 'string' && s.length <= max && !/[<>{}\r\n]/u.test(s) ? s.trim() : '';
const words = s => ' ' + placeKey(s).replace(/[^\p{L}\p{N}]+/gu,' ').trim() + ' ';
const uncertain = /[?？]|(?:^|[^\p{L}])(?:если|кажется|возможно|собирается|хочет|может быть|наверное|хотел[аи]?|завтра|будет|maybe|might|would|tomorrow|plans? to|if|perhaps)(?!\p{L})/iu;
const observed = /(?:разбит|заперт|заперл|отремонтиров|оставил|оставлен|заколоч|сломал|почин|установил|перекрыт|опечатан|выставил[аи]? охран|broke|shattered|locked|boarded up|left behind|repaired|sealed|installed)/iu;
const commercial = /(?:магазин|лавк[аиу]|рынок|кафе|аптек[аиу]|мастерск[аои]|ресторан|торговл|продаж|касса|shop|store|market|cafe|café|trading)/iu;
const shutdown = /(?:закрыт|закрыл[аи]?сь|прекращен|closed|shut down)/iu;
const reopened = /(?:открыт|открыл[аи]?сь|возобнов|reopened|now open)/iu;
const safe = (redact,row) => !redact || [row.name,row.place,row.quote].every(v => redact(v) === v);
const byName = (a,b) => words(a) === words(b);

export function trimPlaceSources(state, chat) {
    if (!Array.isArray(state.places)) return;
    state.places = state.places.filter(row => {
        if (!row.source) return true;
        const [id,hash,swipe] = row.source;
        const msg = chat[id];
        return msg && (msg.swipe_id ?? 0) === swipe && hashText(msg.mes) === hash;
    });
}

export function observePlaces(state, before, report, reply, source) {
    const props = report?.play?.props;
    if (!state.places?.length && !Array.isArray(props)) return;
    const redact = secretRedactor(state);
    const narration = Array.isArray(props)
        ? String(reply || '').replace(/«[^»]*»|“[^”]*”|"[^"]*"|^\s*[—–]\s.*$/gmu,'') : '';
    const carried = name => state.items?.some(item => byName(item,name));
    const now = Date.parse(state.time + 'Z');
    let rows = (Array.isArray(state.places) ? state.places : []).filter(row =>
        safe(redact,row) && (!row.until || now < row.until) && !(row.item && carried(row.name)));
    for (const p of Array.isArray(props) ? props.slice(0,4) : []) {
        const name = text(p?.name, 48);
        const quote = text(p?.quote, 160);
        const place = text(p?.previous === true ? before.location : state.location, 60);
        if (!place || !name || quote.length < 7 || !narration.includes(quote) || uncertain.test(quote)
            || !words(quote).includes(words(name)) || !/[\p{L}\p{N}]/u.test(name)
            || !safe(redact,{name,quote,place})) continue;
        const same = row => placeKey(row.place) === placeKey(place) && byName(row.name,name);
        const old = rows.find(same);
        if (p.removed === true) {
            rows = rows.filter(row => !same(row));
            continue;
        }
        const shop = commercial.test(quote) && (shutdown.test(quote) || reopened.test(quote))
            && !/(?:не (?:закры|откры)|not (?:closed|open))/iu.test(quote);
        if (!old && p.lasting !== true && !observed.test(quote) && !shop) continue;
        if (old && old.quote === quote) continue;
        const item = p.left === true || old?.item;
        if (item && carried(name)) continue;
        const row = { place, name, quote, at:state.time };
        if (source) row.source = source;
        if (item) row.item = true;
        if (shop) {
            // Last seen closed is useful until the next opening. Never invent a
            // permanent ban on entering a location, or close unrelated shops.
            if (placeKey(state.location) === placeKey(place)) state.shop = null;
            row.shop = shutdown.test(quote) && !reopened.test(quote) ? 'closed' : 'open';
        }
        if (p.temporary === true || (shop && !/навсегда|permanently/iu.test(quote)) || /на ночь|до утра|overnight|until morning/iu.test(quote)) {
            const dawn = new Date(now);
            dawn.setUTCHours(7,0,0,0);
            row.until = dawn.getTime() + (dawn.getTime() <= now ? 86400000 : 0);
        }
        rows = rows.filter(entry => !same(entry));
        rows.push(row);
        const local = rows.filter(entry => placeKey(entry.place) === placeKey(place));
        if (local.length > 4) rows.splice(rows.indexOf(local[0]),1);
    }
    if (rows.length) state.places = rows.slice(-24);
    else delete state.places;
}

export function observations(state, location) {
    if (!Array.isArray(state.places) || !location) return [];
    const redact = secretRedactor(state);
    const time = Date.parse(state.time + 'Z');
    return state.places.filter(row => placeKey(row.place) === placeKey(location)
        && (!row.until || row.until > time) && safe(redact,row)).reverse();
}

// Enforce an observed closure only for this specific business, never
// across a market or neighbourhood with several possible vendors.
export function closure(state, vendor) {
    if (!vendor || !state.places?.length) return null;
    return observations(state,state.location).find(row =>
        row.shop === 'closed' && (byName(row.name,vendor) || words(row.quote).includes(words(vendor)))) || null;
}

export function placeContext(state, action) {
    if (!state.places?.length) return '';
    const here = placeKey(state.location);
    const route = words(action);
    // Give the narrator the destination on the travel turn, before the tracker
    // confirms arrival. Never leak other locations from an unrelated scene.
    const destination = state.places.find(row => placeKey(row.place) !== here && route.includes(words(row.place)))?.place;
    const facts = observations(state, destination || state.location)
        .filter(row => destination || !state.play?.props?.some(p => p.quote === row.quote))
        .sort((a,b) => Number(route.includes(words(b.name))) - Number(route.includes(words(a.name))))
        .slice(0,2);
    return facts.length ? JSON.stringify([facts[0].place, ...facts.map(row => row.quote)]) : '';
}
