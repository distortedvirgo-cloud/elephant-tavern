// A deadline is a ceiling, never evidence that waiting or sleeping succeeded.
const hours = new Map([
    ['утра', 7], ['morning', 7], ['рассвета', 6], ['dawn', 6],
    ['полудня', 12], ['noon', 12], ['вечера', 18], ['evening', 18],
    ['ночи', 22], ['night', 22], ['полуночи', 0], ['midnight', 0],
]);

function clockMinutes(raw, allowBareHour) {
    const m = raw.match(/^([01]?\d|2[0-3])(?:[:.]([0-5]\d))?(?:\s*([ap])\.?m)?$/iu);
    if (!m || (!allowBareHour && !m[2] && !m[3])) return;
    let hour = Number(m[1]);
    if (m[3]) {
        if (hour < 1 || hour > 12) return;
        hour = hour % 12 + (m[3].toLowerCase() === 'p' ? 12 : 0);
    }
    return hour * 60 + Number(m[2] || 0);
}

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
        const target = hours.has(arg) ? hours.get(arg) * 60 : clockMinutes(arg, until);
        if (target === undefined) return null;
        const current = /T([01]\d|2[0-3]):([0-5]\d)/.exec(time);
        if (!current) return null;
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

// Apply the same evidence filter to waiting and recovery. Keep the rest of
// the turn when only a question or a future possibility needs excluding.
export function factualProse(prose) {
    return prose.split(/(?<=[.!?…])\s+|\n+/u).filter(line =>
        !/[?？]|(?:^|[^\p{L}])(?:если(?: бы)?|якобы|будто|собираешься|собираетесь|хочешь|хотите|представь|возможно|наверное|if|suppose|imagine|might|would|could|plan to)(?!\p{L})/iu.test(line)).join(' ');
}

// Fill in a missing clock only for a completed transition with visible evidence.
// Explicit timestamps and earlier interruptions always take priority.
export function completedWait(text, time, prose, report) {
    const intent = waitIntent(text, time);
    if (!intent || report?.interruption || report?.encounter || report?.play?.window
        || /не (?:наступ|дожд)|не успе|прерва|едва |внезапно|неожиданно|раньше срок|interrupted|before you|sudden/iu.test(prose)) return 0;
    const stamp = Date.parse(time + 'Z') + intent.minutes * 60000;
    if (!Number.isFinite(stamp)) return 0;
    const date = new Date(stamp);
    const hour = date.getUTCHours();
    const target = hour * 60 + date.getUTCMinutes();
    const clocks = prose.matchAll(/(?:часы (?:показыва(?:ют|ли) )?|на часах |стрелки |было |clock (?:reads? |shows? )?|it (?:was|is) )[—–-]?\s*(\d{1,2}(?::\d{2})?(?:\s*[ap]\.?m)?)(?![\d\p{L}:])/giu);
    for (const m of clocks) if (clockMinutes(m[1],false) === target) return intent.minutes;
    if (hours.has(intent.arg) && signs.some(([h,re]) => h === hour && re.test(prose))) return intent.minutes;
    return 0;
}

export function daylight(iso) {
    const hour = Number(iso?.slice(11,13));
    if (!Number.isInteger(hour) || hour < 0 || hour > 23) return;
    return hour < 5 || hour >= 22 ? 'night' : hour < 8 ? 'dawn' : hour < 18 ? 'day' : 'dusk';
}

const weatherTypes = new Set(['clear','rain','storm','snow','fog','ash','wind','blizzard','sandstorm']);

// Keep the world's outdoor weather through interior scenes and uninformative
// tracker footers. A blizzard or a sandstorm is more specific than "storm".
export function trackerWeather(text) {
    text = String(text || '').replace(/\bno (?:rain|snow|fog)\b|без (?:дождя|снега|тумана)/giu,'');
    if (/sandstorm|dust storm|песчан\p{L}* бур|пыльн\p{L}* бур/iu.test(text)) return 'sandstorm';
    if (/blizzard|snowstorm|snow storm|метел|вьюг|пург/iu.test(text)) return 'blizzard';
    if (/storm|thunder|гроз|шторм/iu.test(text)) return 'storm';
    if (/rain|drizzle|дожд|ливн|ливень|морос/iu.test(text)) return 'rain';
    if (/snow|снег/iu.test(text)) return 'snow';
    if (/fog|mist|туман/iu.test(text)) return 'fog';
    if (/ashfall|falling ash|пепел|пеплопад/iu.test(text)) return 'ash';
    if (/windy|strong wind|ветрен|сильный ветер/iu.test(text)) return 'wind';
    if (/clear|sunny|ясн|солнечн|безоблачн/iu.test(text)) return 'clear';
}

// Never roll random weather over a card, an interior or a reported scene.
export function weatherAt(previous, tracker, report, prose) {
    for (const weather of [tracker?.weather, report?.weather]) if (weatherTypes.has(weather)) return weather;
    prose = String(prose || '').replace(/^\s*[—–]\s.*$/gmu, '');
    if (report?.indoor || /(?:если|может|обещают|прогноз|forecast|might|could|would) /iu.test(prose)) return previous;
    if (/(?:дождь|ливень|снег|гроза|метель|ветер|туман|буря) (?:законч|прекрат|переста|стих|кончил|рассеял)|небо (?:прояснилось|очистилось)|(?:rain|snow|fog|storm|wind) (?:has )?(?:stopped|cleared|subsided)/iu.test(prose)) return 'clear';
    if (/(?:разыгралась|началась|поднялась) (?:метель|пурга|вьюга|песчаная буря|пыльная буря)|(?:blizzard|sandstorm|dust storm) (?:began|struck|hit)/iu.test(prose)) return trackerWeather(prose);
    if (/разразилась гроза|thunderstorm broke/iu.test(prose)) return 'storm';
    if (/(?:начался|пош[её]л|зарядил|хлынул) (?:сильный |мелкий )?(?:дождь|ливень)|started (?:to rain|raining)/iu.test(prose)) return 'rain';
    if (/(?:начался|пош[её]л|повалил) снег|started (?:to snow|snowing)/iu.test(prose)) return 'snow';
    if (/(?:опустился|сгустился) туман|fog (?:settled|rolled in)/iu.test(prose)) return 'fog';
    return previous;
}
