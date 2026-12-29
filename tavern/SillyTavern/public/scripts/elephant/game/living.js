import { blockOf, cannotLeave, has, speechRule } from './status.js';
import { secretRedactor } from './story-memory.js';
import { LIVING_TRACKER, LIVING_STORY } from './living-prompts.js';

// Persist only choices from this vocabulary. Never echo helper prose, private
// thoughts or even the supporting quotation into a shared prompt.
const traits = {
    drive: ['freedom','belonging','security','truth','recognition','repair'],
    fear: ['loss','failure','betrayal','exposure','rejection'],
    pressure: ['bargain','confront','withdraw','deflect','seek_help'],
};
const beliefs = ['ally','rival','unreliable','hiding','threat','neutral'];
// A hearsay label never carries withheld facts or suspicions about their existence.
const shareable = ['ally','rival','unreliable','threat'];
const contacts = ['introduced','compared plans','disagreed','kept distance','coordinated'];
const openings = {
    arrival: 'may approach after the planned arrival if still here',
    obligation: 'take a practical step about the existing commitment',
    doubt: 'act on a doubt without assuming it is true',
    plan: 'pursue own plan independently',
    connection: 'take a small independent step or suggest meeting again',
};
const PLAYER = '@player';
const key = text => typeof text === 'string' ? text.trim().toLowerCase().replaceAll('ё','е').replace(/\s+/gu, ' ') : '';
const names = n => [n.name, ...(Array.isArray(n.aliases) ? n.aliases : [])].map(key).filter(Boolean);
const links = n => Array.isArray(n.life?.links) ? n.life.links.filter(x => x?.name).slice(-4) : [];
const free = n => !cannotLeave(n) && !speechRule(n) && !has(n, 'ability:hypnosis') && !has(n, 'ability:mirror');
const values = traitsOf => Object.fromEntries(Object.entries(traits).flatMap(([k,v]) =>
    v.includes(traitsOf?.[k]) ? [[k,traitsOf[k]]] : []));
const safeName = text => typeof text === 'string' && /^[\p{L}\p{N}\p{M} .’'_-]{1,48}$/u.test(text);
const words = text => ' ' + key(text).replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim() + ' ';
const mentions = (n, cue) => names(n).some(alias => cue.includes(words(alias)));
const tied = (n, peer) => links(n).findLast(link => key(peer.name) === key(link.name));
const playerTie = n => links(n).findLast(link => link.name === PLAYER);

function connect(n, peer, patch) {
    const link = peer ? tied(n, peer) : playerTie(n);
    const other = links(n).filter(x => x !== link);
    n.life ??= {};
    n.life.links = [...other, { ...link, name:peer?.name || PLAYER, ...patch }].slice(-4);
}

function collapse(entries) {
    const sorted = entries.sort((a,b) => a.turn - b.turn);
    return sorted.filter(x => sorted.findLast(y => key(y.name) === key(x.name)) === x).slice(-4);
}

// Rebind canonical references before the engine discards an alias. If the old
// name is reused later, the new person must not inherit this history.
export function mergeLiving(keep, drop, state) {
    for (const [id,n] of Object.entries(state?.npcs || {})) {
        if (state.initiative?.id === id && n === drop) {
            state.initiative.id = Object.keys(state.npcs).find(k => state.npcs[k] === keep);
        }
        if (n === keep || n === drop || !tied(n,drop)) continue;
        n.life.links = collapse(links(n).map(x => key(x.name) === key(drop.name) ? { ...x, name:keep.name } : x));
    }
    if (!keep.life && !drop.life) return;
    const latest = (keep.life?.turn ?? -1) >= (drop.life?.turn ?? -1) ? keep : drop;
    const earlier = latest === drop ? keep : drop;
    const self = [key(keep.name),key(drop.name)];
    const all = [...links(earlier), ...links(latest)].filter(x => !self.includes(key(x.name)));
    const heard = latest.life?.heard || earlier.life?.heard;
    keep.life = { ...values(earlier.life), ...values(latest.life), turn:latest.life?.turn,
        links:collapse(all) };
    if (heard && !playerTie(keep)) keep.life.heard = heard;
}

function observe(state, change, {reply, userName}, allowed) {
    const cue = change?.cue;
    if (typeof cue !== 'string' || cue.trim().length < 8 || cue.length > 240 || /[<>]/u.test(cue)
        || typeof reply !== 'string' || !reply.replace(/<!--[\s\S]*?-->/gu,'').includes(cue)) return;
    const redact = secretRedactor(state);
    if (redact && redact(cue) !== cue) return;
    const text = words(cue);
    const actor = name => {
        if (!key(name) || key(name) === key(userName)) return;
        const matches = Object.values(state.npcs).filter(n => names(n).includes(key(name)));
        const n = matches[0];
        if (matches.length !== 1 || !n.present || n.seen !== state.turn || !allowed(n) || !mentions(n,text)) return;
        return n;
    };
    const n = actor(change.who);
    if (!n) return;
    const update = values(change);
    const player = change.toward === PLAYER;
    const peer = player ? null : actor(change.toward);
    if (beliefs.includes(change.belief) && (player || (peer && peer !== n))) {
        const updateTie = { belief:change.belief, turn:state.turn };
        if (player) {
            const prior = playerTie(n);
            const repeated = prior?.belief === change.belief && prior.turn < state.turn;
            const publicRemark = change.public === true && Object.values(state.npcs).some(p =>
                p !== n && p.present && p.seen === state.turn && allowed(p) && mentions(p,text));
            updateTie.share = shareable.includes(change.belief) && (repeated || publicRemark);
            if (n.life) delete n.life.heard;
        }
        connect(n, peer, updateTie);
    }
    if (Object.keys(update).length) n.life = { ...n.life, ...update, turn:state.turn };
}

// No source text, names, plans or secrets are handed off, and the marker
// is never accepted as a first-hand belief for a second hop.
function hearOpinion(from, to, turn) {
    const own = playerTie(from);
    if (own?.share !== true || !shareable.includes(own.belief) || playerTie(to)) return;
    to.life.heard = { belief:own.belief, until:turn + 12 };
}

// A regular schedule alone never creates a new acquaintance. A concrete
// arrival can introduce two people. Otherwise only an existing tie can evolve.
// Bound the work to one independent encounter and a short list per place.
function offstage(state, { activityAt, before }, allowed) {
    if (!state.location || !state.time || !before?.time || before.time >= state.time) return;
    const places = new Map();
    const here = key(state.location);
    const date = state.time.slice(0,10);
    for (const n of Object.values(state.npcs)) {
        if (n.present || !allowed(n) || n.plan?.blocked && !n.plan.completedAt || n.plan?.dueAt && !n.plan.completedAt) continue;
        const arrived = n.plan?.completedAt > before.time && n.plan.completedAt <= state.time && n.plan.destination;
        const routine = !arrived && activityAt?.(n,state.time);
        const place = key(arrived || (!routine?.busy && routine?.where_ru));
        if (!place || place === here || place === key(before.location)) continue;
        const peers = places.get(place) || [];
        for (const p of peers) {
            const a = tied(n,p.n), b = tied(p.n,n);
            if (!a && !b && !arrived && !p.arrived) continue;
            // Do not match different times crossed by one large skip.
            if (arrived && p.arrived && n.plan.completedAt !== p.n.plan.completedAt) continue;
            if (Boolean(arrived) !== Boolean(p.arrived)) {
                const at = arrived ? n.plan.completedAt : p.n.plan.completedAt;
                const act = activityAt?.(arrived ? p.n : n, at);
                if (!act || act.busy || key(act.where_ru) !== place) continue;
            }
            if (a?.date === date || b?.date === date) continue;
            const views = [a?.belief,b?.belief];
            const contact = views.includes('threat') ? 'kept distance'
                : views.includes('rival') ? 'disagreed'
                    : views.includes('ally') ? 'coordinated' : a || b ? 'compared plans' : 'introduced';
            const patch = { contact, date, turn:state.turn };
            connect(n, p.n, patch);
            connect(p.n, n, patch);
            if (contact !== 'kept distance' && contact !== 'disagreed') {
                hearOpinion(n, p.n, state.turn);
                hearOpinion(p.n, n, state.turn);
            }
            return;
        }
        if (peers.length < 6) peers.push({n,arrived});
        places.set(place,peers);
    }
}

function initiative(state, {before}, allowed) {
    if (state.turn - (state.initiative?.turn ?? -10) < 5 || state.enc || state.crossing
        || blockOf(state) === 'act' || ['choice','tension'].includes(state.tempo?.kind)
        || state.play?.window || state.play?.task) return;
    const entries = Object.entries(state.npcs);
    const alone = !entries.some(([,n]) => n.present);
    const idle = state.tempo?.idle || state.tempo?.kind === 'resolution';
    let best;
    for (const [id,n] of entries) {
        if (!allowed(n) || n.court?.pause || n.plan?.blocked && !n.plan.completedAt) continue;
        let cue;
        if (!n.present) {
            // An arrival is a possible opening, never proof of presence.
            const p = n.plan;
            if (!alone || !p?.known || !p.destination || key(p.destination) !== key(state.location)
                || !before?.time || !(p.completedAt > before.time && p.completedAt <= state.time)
                || Date.parse(state.time + 'Z') - Date.parse(p.completedAt + 'Z') > 900000) continue;
            cue = 'arrival';
        } else {
            const reunion = n.meets?.at(-1)?.turn === state.turn && n.meets.length > 1;
            if (!idle && !reunion) continue;
            const obligation = (state.obligations || []).findLast(o =>
                (o.from === id && o.to === PLAYER || o.to === id && o.from === PLAYER)
                && (o.status === 'open' || o.updated > (state.initiative?.turn ?? 0)));
            const belief = playerTie(n)?.belief;
            if (obligation) cue = 'obligation';
            else if (['rival','unreliable','hiding','threat'].includes(belief)) cue = 'doubt';
            else if (n.plan && !n.plan.completedAt) cue = 'plan';
            else if (n.life?.drive || belief === 'ally') cue = 'connection';
            if (!cue) continue;
        }
        if (!best || best.id === state.initiative?.id) best = { id, cue, turn:state.turn };
    }
    if (best) state.initiative = best;
}

export function advanceLiving(state, report, options = {}) {
    if (state.enc?.status === 'active') return;
    const allowed = n => {
        if (!free(n)) return false;
        const conditions = options.previousConditions?.get(n);
        // A one-turn sleep or trance still covers the reply that expired it.
        return !conditions?.size || free({ statuses:Array.from(conditions, id => ({ id, left:1 })) });
    };
    observe(state, report?.life, options, allowed);
    offstage(state, options, allowed);
    initiative(state, options, allowed);
}

export function livingTracker(state, rules = LIVING_TRACKER) {
    if (!rules || state.enc?.status === 'active') return '';
    const current = [];
    for (const n of Object.values(state.npcs)) {
        if (!n.present || !n.life || !safeName(n.name)) continue;
        const profile = values(n.life);
        if (Object.keys(profile).length) current.push({ who:n.name, ...profile });
        if (current.length === 2) break;
    }
    if (!current.length) return rules;
    const data = JSON.stringify(current);
    const redact = secretRedactor(state);
    return redact && redact(data) !== data ? rules : rules + '\nPrior tendencies: ' + data;
}

export function livingContext(state, render = actors => LIVING_STORY.replace('{{actors}}', () => actors)) {
    if (state.enc?.status === 'active' || blockOf(state) === 'act') return '';
    const opening = state.initiative;
    const current = opening?.turn === state.turn && !state.play?.window && !state.play?.task && !state.crossing
        && Object.hasOwn(openings,opening?.cue) && Object.hasOwn(state.npcs,opening?.id) ? opening : null;
    const present = Object.entries(state.npcs).filter(([,n]) => n.present && free(n) && safeName(n.name)).slice(0,12);
    const actors = [];
    const add = (id, n) => {
        if (!n || !safeName(n.name) || !free(n)) return;
        const traitsForActor = values(n.life);
        if (n.present) {
            const peer = present.find(([,p]) => n !== p && tied(n,p));
            const link = peer ? tied(n, peer[1]) : playerTie(n);
            if (link && beliefs.includes(link.belief) && link.belief !== 'neutral') {
                traitsForActor.belief = [peer?.[1].name || PLAYER,link.belief];
            }
            if (peer && contacts.includes(link.contact)) traitsForActor.shared = [peer[1].name,link.contact];
            const heard = n.life?.heard;
            if (heard?.until >= state.turn && shareable.includes(heard.belief) && !playerTie(n)) {
                traitsForActor.hearsay = [PLAYER,heard.belief];
            }
        }
        if (current?.id === id && Object.hasOwn(openings,current.cue)) traitsForActor.initiative = openings[current.cue];
        if (Object.keys(traitsForActor).length) actors.push({ actor:n.name, ...traitsForActor });
    };
    if (current) {
        const n = state.npcs[current.id];
        if (n.present || current.cue === 'arrival' && !present.length && n.plan?.known
            && n.plan.destination && key(n.plan.destination) === key(state.location)) add(current.id,n);
    }
    for (const [id,n] of present) {
        if (actors.length >= 2) break;
        if (id !== current?.id && n.life) add(id,n);
    }
    if (!actors.length) return '';
    const payload = JSON.stringify(actors);
    const redact = secretRedactor(state);
    if (redact && redact(payload) !== payload) return '';
    return render(payload);
}
