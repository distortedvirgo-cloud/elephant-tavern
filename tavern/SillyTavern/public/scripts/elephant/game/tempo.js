import { waitIntent } from './transition.js';
import { isOutOfCharacter } from './portrayal.js';
import { render, isChanged } from './prompts.js';
import { calendar } from './interaction.js';
import { listOf } from './status.js';

const closeUp = /(?:не (?:пропускай|спеши|перематывай)|подробно|по шагам|slow down|do not skip|don't skip|step by step)/iu;
const onward = /^(?:\(?continue\)?|дальше|продолжай|продолжить|пропусти рутину|перемотай|skip ahead|…|\.{2,})[.!\s]*$/iu;

export function nextBeat(state, report, cut) {
    const beat = report?.scene_beat;
    if (beat === 'choice' || beat === 'tension') return { kind:beat, idle:0 };
    if (cut || report?.scene_changed || Number(report?.minutes) >= 180) return { kind:'arrival', idle:0 };
    if (beat === 'routine' || beat === 'repeat') return { kind:beat, idle:Math.min(3, (state.tempo?.idle || 0) + 1) };
    return { kind:['discovery','resolution'].includes(beat) ? beat : 'open', idle:0 };
}

// Only deadlines known to the player can interrupt a transition. Hidden plans
// advance normally and leave evidence via advanceNpcPlans.
export function cutLimit(state, text = '', contested = false, { completedRest = false } = {}) {
    if (contested || state.enc?.status === 'active' || closeUp.test(text) || isOutOfCharacter(text) || text.includes('?')) return 0;
    const people = Object.values(state.npcs || {});
    // Keep timed statuses in close-up when planning the next scene. If the
    // story has already shown rest, count its time, still respecting deadlines.
    if (!completedRest && (listOf(state).length || people.some(n => n.present && listOf(n).length))) return 0;
    const limit = waitIntent(text, state.time)?.minutes ?? 1440;
    return Math.min(limit, calendar(state)[0]?.minutes ?? limit);
}

export function pacePrompt(state, text = '', style = 'balanced', contested = false, signals = []) {
    if (isOutOfCharacter(text) || state?.enc?.status === 'active') return '';
    const limit = state ? cutLimit(state, text, contested) : 1440;
    const prev = state?.tempo || {};
    const wait = state && limit > 0 && waitIntent(text, state.time);
    const stalled = signals.includes('repeated narration') || prev.idle >= (style === 'brisk' ? 1 : 2);
    const lead = onward.test(text.trim()) || stalled;
    const mode = (!wait && limit < 10) || closeUp.test(text) || text.includes('?') ? 'focus'
        : wait ? 'lead' : prev.kind === 'choice' ? 'choice' : prev.kind === 'tension' ? 'focus' : lead ? 'lead'
            : prev.kind === 'resolution' ? 'bridge' : prev.kind === 'arrival' ? 'land' : 'flow';
    const target = wait && Date.parse(state.time + 'Z') + limit * 60000;
    const stop = wait && Number.isFinite(target) ? render('wait_until', {
        at:new Date(target).toISOString().slice(0,16), minutes:limit,
    }) : '';
    const timing = state && limit >= 10 && mode !== 'focus' ? render('time_cut') : '';
    const close = mode === 'focus';
    const guide = isChanged('pace_master') ? '' : render('pace_' + mode);
    return [(!close || isChanged('auto_pace')) && render('auto_pace'), render('pace_master', {
        mode, style:['brisk','slow'].includes(style) ? style : 'balanced',
        limit:mode === 'focus' ? 0 : limit, previous:prev.kind || 'open',
    }), guide, timing, stop].filter(Boolean).join('\n');
}
