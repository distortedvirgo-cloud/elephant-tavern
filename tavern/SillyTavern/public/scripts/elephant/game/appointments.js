import { placeKey } from './place-history.js';
import { calendar } from './interaction.js';
import { cutLimit } from './tempo.js';
import { waitIntent } from './transition.js';
import { cannotLeave } from './status.js';

// Keep the clock, route estimate and player-facing actions on the same
// public appointment. A known plan is not a guarantee of physical presence.
export function appointmentCue(state, playerText, trip) {
    if (state.enc || state.play?.window || state.play?.task) return;
    const event = calendar(state)[0];
    if (!event || event.minutes > 1440) return;
    const wait = waitIntent(playerText, state.time);
    if (!trip && !(wait && wait.minutes >= event.minutes) && event.minutes > 15) return;
    if (trip && event.minutes > (trip.minutes || 0) + 30 && placeKey(event.place) !== placeKey(trip.path.at(-1))) return;
    return JSON.stringify({ at:event.at, where:event.place || undefined, announced:event.quote });
}

export function planAction(state, event) {
    if (!event || state.enc || state.play?.window || state.play?.task || cannotLeave(state)) return;
    if (event.place && placeKey(event.place) !== placeKey(state.location)) return { destination:event.place };
    if (!event.minutes || event.minutes >= 1440 || !event.place) return;
    const until = event.at.slice(11,16);
    const draft = 'Жду до ' + until + '.';
    if (waitIntent(draft,state.time)?.minutes !== event.minutes || cutLimit(state,draft) !== event.minutes) return;
    return { until, draft };
}

export function appointmentMargin(state, trip) {
    if (!trip?.minutes || trip.explore) return '';
    const row = calendar(state)[0];
    if (!row?.place || placeKey(row.place) !== placeKey(trip.path.at(-1)) || row.minutes >= 1440) return '';
    const delta = row.minutes - trip.minutes;
    const margin = delta === 0 ? 'впритык' : delta < 0 ? 'на ' + -delta + ' мин позже' : 'в запасе ' + delta + ' мин';
    return 'К ' + row.at.slice(11,16) + ' · ' + margin;
}
