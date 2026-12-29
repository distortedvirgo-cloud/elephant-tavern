// A deadline is a ceiling, never evidence that waiting or sleeping succeeded.
const hours = new Map([
    ['утра', 7], ['morning', 7], ['рассвета', 6], ['dawn', 6],
    ['полудня', 12], ['noon', 12], ['вечера', 18], ['evening', 18],
    ['ночи', 22], ['night', 22], ['полуночи', 0], ['midnight', 0],
]);

export function waitIntent(text, time) {
    const input = String(text || '').trim().toLowerCase().replace(/^\*|\*$/gu, '').trim().replace(/[.!…]+$/u,'').trim();
    const match = input.match(/^(?:(?:я )?(?:жду|подожду|дожидаюсь|перемотай|перематываю|пропускаю время|сплю|отдыхаю|ложусь спать)|(?:i )?(?:wait|skip|rest|sleep))(?: (?:до|until|till|to|на|for))? (.+)$/u);
    if (!match) return null;
    const until = / (?:до|until|till|to) /u.test(input);
    const arg = until ? match[1].replace(/^(\d{1,2})\s*(?:час(?:а|ов)?|ч)$/u,'$1') : match[1];
    const relative = arg.match(/^(\d{1,4}|час|полчаса|часа два|an hour|half an hour)(?:\s*(час(?:а|ов)?|ч|минут(?:у|ы)?|мин|hours?|minutes?))?$/u);
    let minutes;
    if (relative && !until) {
        const [,n,unit] = relative;
        if (unit && !/^\d+$/.test(n)) return null;
        if (unit) minutes = Number(n) * (/^(ч|h)/.test(unit) ? 60 : 1);
        else if (n === 'полчаса' || n === 'half an hour') minutes = 30;
        else if (n === 'часа два') minutes = 120;
        else if (n === 'час' || n === 'an hour') minutes = 60;
    }
    if (minutes == null) {
        const clock = arg.match(/^([01]?\d|2[0-3])(?:[:.]([0-5]\d))?$/u);
        if (clock && !clock[2] && !until) return null;
        if (!clock && !hours.has(arg)) return null;
        const current = /T([01]\d|2[0-3]):([0-5]\d)/.exec(time);
        if (!current) return null;
        const target = clock ? Number(clock[1])*60 + Number(clock[2] || 0) : hours.get(arg)*60;
        minutes = (target - Number(current[1])*60 - Number(current[2]) + 1440) % 1440;
    }
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440) return null;
    return { minutes, arg };
}

const signs = [
    [7, /наутро|(?:наступило|настало|пришло) утро|утром |к утру|(?:next|by) morning/iu],
    [6, /на рассвете|(?:к|до) рассвета|at dawn/iu],
    [12, /к полудню|в полдень|at noon/iu],
    [18, /(?:наступил|настал|приш[её]л) вечер|к вечеру|под вечер|вечером |by evening|evening (?:falls|came)/iu],
    [22, /(?:наступила|настала) ночь|к ночи|night fell/iu],
    [0, /в полночь|к полуночи|at midnight/iu],
];

// Fill in a missing clock only for a completed transition with visible evidence.
// Explicit timestamps and earlier interruptions always take priority.
export function completedWait(text, time, prose, report) {
    const intent = waitIntent(text, time);
    if (!intent || report?.interruption || report?.encounter || report?.play?.window
        || /не (?:наступ|дожд)|не успе|прерва|едва |внезапно|неожиданно|раньше срок|interrupted|before you|sudden/iu.test(prose)) return 0;
    const stamp = Date.parse(time + 'Z') + intent.minutes * 60000;
    if (!Number.isFinite(stamp)) return 0;
    const clock = new Date(stamp).toISOString().slice(11,16);
    const clocks = prose.matchAll(/(?:часы (?:показыва(?:ют|ли) )?|на часах |стрелки |было |clock |it was )[—–-]?\s*(\d{1,2}:\d{2})/giu);
    for (const m of clocks) if (m[1].padStart(5,'0') === clock) return intent.minutes;
    const hour = Number(clock.slice(0,2));
    if (hours.has(intent.arg) && signs.some(([h,re]) => h === hour && re.test(prose))) return intent.minutes;
    return 0;
}

export function daylight(iso) {
    const hour = Number(iso?.slice(11,13));
    if (!Number.isInteger(hour) || hour < 0 || hour > 23) return;
    return hour < 5 || hour >= 22 ? 'night' : hour < 8 ? 'dawn' : hour < 18 ? 'day' : 'dusk';
}

const weatherTypes = new Set(['clear','rain','storm','snow','fog','ash','wind','blizzard','sandstorm']);
// Never roll random weather over a card, an interior or a reported scene.
export function weatherAt(previous, tracker, report, prose) {
    for (const weather of [tracker?.weather, report?.weather]) if (weatherTypes.has(weather)) return weather;
    if (report?.indoor || /(?:если|может|обещают|прогноз|forecast|might|could|would) /iu.test(prose)) return previous;
    if (/(?:дождь|ливень|снег|гроза) (?:законч|прекрат|переста|стих|кончил)|небо (?:прояснилось|очистилось)|(?:rain|snow) (?:has )?stopped/iu.test(prose)) return 'clear';
    if (/разразилась гроза|thunderstorm broke/iu.test(prose)) return 'storm';
    if (/(?:начался|пош[её]л|зарядил|хлынул) (?:сильный |мелкий )?(?:дождь|ливень)|started (?:to rain|raining)/iu.test(prose)) return 'rain';
    if (/(?:начался|пош[её]л|повалил) снег|started (?:to snow|snowing)/iu.test(prose)) return 'snow';
    if (/(?:опустился|сгустился) туман|fog (?:settled|rolled in)/iu.test(prose)) return 'fog';
    return previous;
}
