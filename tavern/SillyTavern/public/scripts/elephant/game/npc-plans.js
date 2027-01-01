import { secretRedactor } from './story-memory.js';
import { cannotLeave } from './status.js';

const clean = (value, length) => typeof value === 'string' ? value.trim().slice(0, length) : '';
const placeKey = value => clean(value, 40).toLowerCase().replaceAll('ё', 'е');
const stamp = value => typeof value === 'string' ? Date.parse(`${value.slice(0, 16)}Z`) : NaN;

function witnessedStep(npc, raw, reply) {
    const evidence = clean(raw?.evidence, 400);
    const words = text => ' ' + text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim() + ' ';
    return evidence.length >= 10 && reply.includes(evidence) && npc.name && words(evidence).includes(words(npc.name));
}

function promote(plan, at) {
    const { delay, ...next } = plan.next;
    return {
        ...next, goal: plan.goal, known: plan.known && next.known,
        previous: plan.step, dueAt: new Date(stamp(at) + delay * 60000).toISOString().slice(0, 16),
    };
}

function followUp(npc, raw, reply) {
    const step = clean(raw?.step_ru, 140);
    const delay = Number(raw?.after_minutes);
    if (!step || !Number.isInteger(delay) || delay < 1 || delay > 43200 || !witnessedStep(npc, raw, reply)) return null;
    const destination = clean(raw.destination_ru, 40);
    return {
        step, delay, destination, leaves: Boolean(destination) || raw.leaves === true,
        notice: clean(raw.notice_ru, 180), noticePlace: clean(raw.notice_place_ru, 40),
        known: raw.known === true,
    };
}

export function updateNpcPlan(npc, change, time, reply = '') {
    if (change?.op === 'advance') {
        if (npc.plan?.next && !npc.plan.completedAt && Number.isFinite(stamp(time)) && !cannotLeave(npc)
            && witnessedStep(npc, change, reply)) npc.plan = promote(npc.plan, time);
        return;
    }
    if (change?.op === 'close') {
        delete npc.plan;
        return;
    }
    if (!['set', 'reschedule'].includes(change?.op)) return;
    const previous = npc.plan;
    const reschedule = change.op === 'reschedule';
    if (reschedule && (!previous || previous.completedAt)) return;
    const goal = clean(change.goal_ru ?? (reschedule ? previous.goal : ''), 120);
    const step = clean(change.step_ru ?? (reschedule ? previous.step : ''), 140);
    if (!goal || !step) return;
    const sameStep = previous?.goal === goal && previous.step === step;
    if (sameStep && !reschedule) {
        if (change.known === true) previous.known = true;
        if (previous.dueAt && !previous.completedAt && !previous.next) previous.next = followUp(npc, change.next, reply);
        return;
    }

    const minutes = Number(change.after_minutes);
    if (reschedule && !(Number.isFinite(minutes) && minutes > 0)) return;
    const now = stamp(time);
    const dueAt = Number.isFinite(now) && Number.isFinite(minutes) && minutes > 0
        ? new Date(now + Math.min(43_200, Math.ceil(minutes)) * 60_000).toISOString().slice(0, 16)
        : '';
    const destination = dueAt ? clean(change.destination_ru ?? (reschedule ? previous.destination : ''), 40) : '';
    npc.plan = {
        goal, step, dueAt, destination,
        next: dueAt ? (reschedule && change.next === undefined ? previous.next : followUp(npc, change.next, reply)) : null,
        leaves: Boolean(dueAt && (destination || (change.leaves ?? (reschedule && previous.leaves)) === true)),
        notice: dueAt ? clean(change.notice_ru ?? (reschedule ? previous.notice : ''), 180) : '',
        noticePlace: dueAt ? clean(change.notice_place_ru ?? (reschedule ? previous.noticePlace : ''), 40) : '',
        known: change.known === true || (sameStep && previous.known === true),
    };
}

// A large time skip may cross both deadlines. A blocked first step delays
// its successor too. Never simulate further steps without fresh evidence.
export function advanceNpcPlans(state, heldThisTurn) {
    const now = stamp(state.time);
    if (!Number.isFinite(now)) return;
    for (const npc of Object.values(state.npcs)) {
        for (let i = 0; i < 2; i++) {
            const plan = npc.plan;
            if (!plan?.dueAt || plan.completedAt || !(stamp(plan.dueAt) <= now)) break;
            if (cannotLeave(npc) || (npc.present && state.enc?.status === 'active')) {
                plan.blocked = true;
                break;
            }
            // Tick happens before this loop. If the restriction just expired,
            // a follow-up cannot have begun while its actor was immobilised.
            const at = plan.blocked || heldThisTurn?.has(npc) ? state.time : plan.dueAt;
            plan.completedAt = at;
            if (plan.notice && plan.noticePlace) {
                const earlier = (npc.planNotices || []).filter(entry => placeKey(entry.place) !== placeKey(plan.noticePlace));
                npc.planNotices = [...earlier, { at, place: plan.noticePlace, text: plan.notice }].slice(-3);
            }
            if (plan.leaves && (!plan.destination || placeKey(plan.destination) !== placeKey(state.location))) npc.present = false;
            if (!plan.next) break;
            npc.plan = promote(plan, at);
        }
    }
}

export function npcPlanSummary(plan) {
    if (!plan) return '';
    const prior = plan.previous ? `previously did: ${plan.previous}. ` : '';
    if (plan.completedAt) return prior + `carried out at ${plan.completedAt}: ${plan.step}${plan.destination ? ` (went to ${plan.destination})` : ''}`;
    return prior + `goal: ${plan.goal}; next: ${plan.step}${plan.dueAt ? ` if unchanged, at ${plan.dueAt}` : ''}`;
}

function localNotices(state) {
    const here = placeKey(state.location);
    if (!here || state.enc?.status === 'active') return [];
    const redact = secretRedactor(state);
    return Object.values(state.npcs)
        .flatMap(npc => npc.planNotices || [])
        .filter(entry => !entry.found && placeKey(entry.place) === here && (!redact || redact(entry.text) === entry.text))
        .sort((a, b) => b.at.localeCompare(a.at))
        .slice(0, 3);
}

export const localPlanConsequences = state => localNotices(state).map(entry => entry.text);

// Resolve against the very same list sent before this turn, before changing
// location or adding new traces. The journal only receives the observed words.
export function discoverNotices(state, report, reply, notes) {
    const available = localNotices(state);
    if (!available.length) return;
    const changes = Array.isArray(report?.discoveries) ? report.discoveries.slice(0, 3) : [];
    for (const [i, entry] of available.entries()) {
        const match = changes.find(d => d?.number === i + 1);
        const quote = clean(match?.evidence, 200);
        const seen = reply.includes(entry.text) ? entry.text : quote;
        if (!seen || (seen !== entry.text && seen.length < 8) || !reply.includes(seen)) continue;
        const redact = secretRedactor(state);
        if (redact && redact(seen) !== seen) continue;
        entry.found = state.turn;
        notes.push({ kind: 'discovery', place: entry.place, text: seen });
    }
}
