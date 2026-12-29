import { waitIntent } from './transition.js';
import { render } from './prompts.js';
import { listOf } from './status.js';

const closeUp = /(?:не (?:пропускай|спеши|перематывай)|подробно|по шагам|slow down|do not skip|don't skip|step by step)/iu;
const onward = /^(?:\(?continue\)?|дальше|продолжай|продолжить|пропусти рутину|перемотай|skip ahead|…|\.{2,})[.!\s]*$/iu;
const ooc = /^\s*(?:\(\(|[([]?(?:ooc|вне роли)\s*[:：)\]–—-])/iu;

export function nextBeat(state, report, cut) {
    const beat = report?.scene_beat;
    if (cut || report?.scene_changed || Number(report?.minutes) >= 180) return { kind:'arrival', idle:0 };
    if (beat === 'routine' || beat === 'repeat') return { kind:beat, idle:Math.min(3, (state.tempo?.idle || 0) + 1) };
    return { kind:['choice','discovery','tension','resolution'].includes(beat) ? beat : 'open', idle:0 };
}

// Only deadlines known to the player can interrupt a transition. Hidden plans
// advance normally and leave evidence via advanceNpcPlans.
export function cutLimit(state, text = '', contested = false, { completedRest = false } = {}) {
    if (contested || state.enc?.status === 'active' || closeUp.test(text) || ooc.test(text) || text.includes('?')) return 0;
    const people = Object.values(state.npcs || {});
    // Keep timed statuses in close-up when planning the next scene. If the
    // story has already shown rest, count its time, still respecting deadlines.
    if (!completedRest && (listOf(state).length || people.some(n => n.present && listOf(n).length))) return 0;
    let limit = waitIntent(text, state.time)?.minutes ?? 1440;
    for (const { plan } of people) {
        if (!plan?.known || !plan.dueAt || plan.completedAt || plan.blocked) continue;
        const remaining = (Date.parse(plan.dueAt + 'Z') - Date.parse(state.time + 'Z')) / 60000;
        if (Number.isFinite(remaining) && remaining >= 0) limit = Math.min(limit, Math.floor(remaining));
    }
    return limit;
}

export function pacePrompt(state, text = '', style = 'balanced', contested = false) {
    if (ooc.test(text) || state?.enc?.status === 'active') return '';
    const limit = state ? cutLimit(state, text, contested) : 1440;
    const prev = state?.tempo || {};
    const wait = state && limit > 0 && waitIntent(text, state.time);
    const lead = wait || onward.test(text.trim()) || prev.idle >= (style === 'brisk' ? 1 : 2);
    const mode = (!wait && limit < 10) || closeUp.test(text) || text.includes('?') ? 'focus'
        : lead ? 'lead' : prev.kind === 'choice' ? 'choice' : prev.kind === 'tension' ? 'focus'
            : prev.kind === 'resolution' ? 'bridge' : prev.kind === 'arrival' ? 'land' : 'flow';
    const target = wait && Date.parse(state.time + 'Z') + limit * 60000;
    const stop = wait && Number.isFinite(target) ? render('wait_until', {
        at:new Date(target).toISOString().slice(0,16), minutes:limit,
    }) : '';
    const timing = state && limit >= 10 && mode !== 'focus' ? render('time_cut') : '';
    return [render('auto_pace'), render('pace_master', {
        mode, style:['brisk','slow'].includes(style) ? style : 'balanced',
        limit:mode === 'focus' ? 0 : limit, previous:prev.kind || 'open',
    }), timing, stop].filter(Boolean).join('\n');
}
