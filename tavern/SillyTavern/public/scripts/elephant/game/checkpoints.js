import { hashText } from '../memory/translate.js';
import { visibleText } from '../stage/visible.js';
import { daylight } from './transition.js';
import { publicText } from './story-memory.js';
import { placeKey } from './place-history.js';

// Derived entirely from the displayed branch. The journal and chat divider
// never add events, text or duplicate copies of game state to the save.
function verified(msg) {
    const record = msg?.extra?.elephant_game;
    if (!record?.state || msg.is_system || (record.replyStamp && record.replyStamp !== hashText(msg.mes))) return;
    return record;
}

export function travelTime(minutes) {
    const hours = Math.floor(minutes / 60);
    return [hours && hours + ' ч', minutes % 60 && minutes % 60 + ' мин'].filter(Boolean).join(' ');
}

export function checkpointAt(chat, index, initial) {
    const msg = chat[index];
    if (!msg || msg.is_user || msg.is_system || msg.extra?.elephantAbilityReceipt) return;
    const record = verified(msg);
    if (!record) return;
    const to = record.state;
    let before;
    for (let i = index - 1; i >= 0; i--) {
        if (chat[i]?.extra?.elephant_game?.state) {
            before = verified(chat[i])?.state;
            if (!before) return;
            break;
        }
    }
    const from = before || initial;
    if (!from) return;
    const moved = !!(from.location && to.location && placeKey(from.location) !== placeKey(to.location));
    const cut = record.notes?.find?.(n => n?.kind === 'time_cut' && n.minutes >= 10);
    if (!moved && !cut) return;
    const delta = (Date.parse(to.time + 'Z') - Date.parse(from.time + 'Z')) / 60000;
    const minutes = Number.isInteger(delta) && delta > 0 ? delta : cut?.minutes || 0;
    const clock = daylight(to.time) ? to.time.slice(11,16) : '';
    const tomorrow = clock && from.time && to.time.slice(0,10) !== from.time.slice(0,10);
    const via = moved && placeKey(to.passage?.from) === placeKey(from.location)
        && placeKey(to.passage?.to) === placeKey(to.location) && Array.isArray(to.passage?.via) ? to.passage.via : [];
    return {
        index, time:to.time, light:daylight(to.time), clock, moved,
        location:to.location || '', from:from.location || '', via,
        duration:travelTime(minutes), tomorrow:Boolean(tomorrow),
    };
}

export function recentCheckpoints(chat, initial, state) {
    const safe = publicText(state);
    const stops = [];
    // Bound a journal jump to a phone-sized slice of history even in years-long chats.
    for (let i = chat.length - 1; i >= Math.max(0,chat.length - 100) && stops.length < 20; i--) {
        const point = checkpointAt(chat,i,initial);
        if (!point) continue;
        const msg = chat[i];
        const shown = visibleText(msg.extra?.display_text || msg.mes)
            .replace(/^\s*\[\s*🕐[^\n]*\]?\s*/u,'').replace(/[*_]+/gu,'').replace(/\s+/gu,' ').trim();
        let excerpt = '';
        if (safe(msg.mes) && safe(shown)) {
            const part = Array.from(shown).slice(0,140).join('');
            excerpt = part + (part.length < shown.length ? '…' : '');
        }
        stops.push({ ...point, excerpt });
    }
    return stops;
}

const horizon = {
    day:'M12 2V4M5 5L6 6M2 12H4M19 5L18 6M20 12H22M8 12a4 4 0 1 1 8 0 4 4 0 1 1-8 0ZM6 18H18M9 21H15',
    dawn:'M3 16H21M6 20H18M6 16A6 6 0 0 1 18 16M12 8V2M9 5L12 2 15 5M3 8L5 10M21 8L19 10',
    dusk:'M3 16H21M6 20H18M6 16A6 6 0 0 1 18 16M12 8V2M9 5L12 8 15 5M3 8L5 10M21 8L19 10',
    night:'M19 16A9 9 0 0 1 9 4a9 9 0 1 0 10 12ZM18 3V9M15 6H21',
};

export function dayIcon(light) {
    return `<svg width="20" height="20" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.7"><path d="${horizon[light] || horizon.day}"/></svg>`;
}

// Sibling of .mes_text so translation, edits, voice separation, clipboard
// and future generation all operate on the original message.
export function paintCheckpoint(element, point, animate = false) {
    let banner = element.querySelector('.eg-checkpoint');
    const body = element.querySelector('.mes_text');
    if (!point || !body) { banner?.remove(); return; }
    const clock = [point.tomorrow && point.time.slice(8,10) + '.' + point.time.slice(5,7),point.clock].filter(Boolean).join(' ');
    const title = point.moved ? point.location : 'Спустя ' + point.duration;
    const key = [title, point.duration, clock].join('\n');
    if (banner?.dataset.key === key) return;
    if (!banner) {
        banner = document.createElement('div');
        banner.className = 'eg-checkpoint';
        body.before(banner);
    }
    banner.dataset.key = key;
    banner.dataset.light = point.light || 'day';
    banner.classList.toggle('eg-appear', animate);
    banner.innerHTML = dayIcon(point.light) + '<strong></strong><time></time>';
    banner.querySelector('strong').textContent = title;
    banner.querySelector('strong').title = title;
    banner.querySelector('time').textContent = [clock,point.moved && point.duration && '+' + point.duration].filter(Boolean).join(' · ');
}

export function pathHtml(stops, when, escape) {
    return '<div class="eg-waypoints">' + stops.map(stop => {
        const via = stop.via.length ? (stop.via.length > 3 ? stop.via.slice(0,2).concat('…') : stop.via) : [];
        const path = stop.moved ? [stop.from,...via,stop.location].join(' → ') : stop.location || 'Переход во времени';
        const title = [when(stop.time),stop.duration && '+' + stop.duration].filter(Boolean).join(' · ');
        return `<button type="button" class="eg-waypoint" data-light="${stop.light || 'day'}" data-jump="${stop.index}">
            ${dayIcon(stop.light)}<span><time>${escape(title)}</time><strong>${escape(path)}</strong><small>${escape(stop.excerpt)}</small></span>
            <i class="fa-solid fa-chevron-right" aria-hidden="true"></i></button>`;
    }).join('') + '</div>';
}
