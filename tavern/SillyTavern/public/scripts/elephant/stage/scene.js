/*
 * Elephant Stage — scene reading.
 * Turns the latest message (+ Elephant Memory's state card when present)
 * into a scene: mood, weather, time of day, place and one-shot events.
 *
 * Two layers:
 *   1. heuristics — instant and free, English + Russian keywords;
 *   2. the cheap helper model — a short JSON verdict that overrides them.
 */

import { visibleText, withoutDrafts } from './visible.js';
import { daylight, weatherAt } from '../game/transition.js';

/** Visual identity of each mood. Colours are used for CSS variables. */
export const MOODS = {
    calm:     { label: 'Спокойно',    icon: '☁️', accent: '#c3c5ce', accent2: '#a195ed', bgA: '#12121b', bgB: '#191727', glow: 0.18, haptic: null },
    cozy:     { label: 'Уютно',       icon: '🕯️', accent: '#ffc58a', accent2: '#ff9f6b', bgA: '#17110c', bgB: '#1d140e', glow: 0.22, haptic: null },
    joy:      { label: 'Радость',     icon: '✨', accent: '#ffe08a', accent2: '#8ad7ff', bgA: '#141420', bgB: '#191a28', glow: 0.25, haptic: 'tick' },
    romance:  { label: 'Романтика',   icon: '💗', accent: '#ff8fb8', accent2: '#c08bff', bgA: '#1a0f17', bgB: '#22111d', glow: 0.3, haptic: 'heartbeat' },
    tension:  { label: 'Напряжение',  icon: '⚡', accent: '#ffb35c', accent2: '#ff5c5c', bgA: '#16100c', bgB: '#1c0f0d', glow: 0.25, haptic: 'tick' },
    combat:   { label: 'Бой',         icon: '⚔️', accent: '#ff5d5d', accent2: '#ffae42', bgA: '#1a0a0a', bgB: '#240d0b', glow: 0.35, haptic: 'hit' },
    mystery:  { label: 'Тайна',       icon: '🔮', accent: '#a98bff', accent2: '#8d9bf5', bgA: '#0f0d1c', bgB: '#120f24', glow: 0.28, haptic: null },
    horror:   { label: 'Жуть',        icon: '🩸', accent: '#c23b3b', accent2: '#6b7a8f', bgA: '#0a0a0c', bgB: '#120a0b', glow: 0.2, haptic: 'heartbeat' },
    sad:      { label: 'Грусть',      icon: '🌧️', accent: '#8fb0d9', accent2: '#7b86a8', bgA: '#0d1118', bgB: '#10141d', glow: 0.15, haptic: null },
    epic:     { label: 'Эпично',      icon: '🔥', accent: '#ffcf5a', accent2: '#ff6b3d', bgA: '#170f08', bgB: '#1f1309', glow: 0.35, haptic: 'rumble' },
    passion:  { label: 'Страсть',     icon: '💋', accent: '#ff4f7a', accent2: '#ff9a5c', bgA: '#1c0a10', bgB: '#270c15', glow: 0.38, haptic: 'heartbeat' },
    playful:  { label: 'Игриво',      icon: '😏', accent: '#ff9ad5', accent2: '#ffd36e', bgA: '#17101a', bgB: '#1e1221', glow: 0.28, haptic: 'tick' },
    dream:    { label: 'Грёзы',       icon: '🌙', accent: '#b9a8ff', accent2: '#ffb3e6', bgA: '#100f1f', bgB: '#17122b', glow: 0.32, haptic: null },
    gloom:    { label: 'Мрачно',      icon: '🌑', accent: '#8a93a6', accent2: '#4d5566', bgA: '#09090c', bgB: '#0e0f13', glow: 0.12, haptic: null },
    uncanny:  { label: 'Странно',     icon: '👁️', accent: '#c6a9ff', accent2: '#c47dff', bgA: '#100f1c', bgB: '#0e0a15', glow: 0.3, haptic: 'heartbeat' },
    festive:  { label: 'Праздник',    icon: '🎉', accent: '#ffd166', accent2: '#ff6fb5', bgA: '#18120c', bgB: '#1e1311', glow: 0.32, haptic: 'tick' },
    noir:     { label: 'Нуар',        icon: '🚬', accent: '#cfd3da', accent2: '#8b6f4e', bgA: '#0b0b0d', bgB: '#131315', glow: 0.14, haptic: null },
    neon:     { label: 'Неон',        icon: '🌃', accent: '#ff4fd8', accent2: '#3df2ff', bgA: '#0d0718', bgB: '#150a26', glow: 0.4, haptic: 'tick' },
    sacred:   { label: 'Свет',        icon: '🕊️', accent: '#f0f0f4', accent2: '#bfe3ff', bgA: '#15130c', bgB: '#1b1a12', glow: 0.34, haptic: null },
    nightmare:{ label: 'Кошмар',      icon: '🕷️', accent: '#b0183a', accent2: '#5b2a8c', bgA: '#070508', bgB: '#10060c', glow: 0.3, haptic: 'heartbeat' },
    wild:     { label: 'Дикая природа', icon: '🍂', accent: '#cfac8b', accent2: '#e0b866', bgA: '#141118', bgB: '#221a21', glow: 0.2, haptic: null },
    abyss:    { label: 'Глубина',     icon: '🌊', accent: '#5cc8ff', accent2: '#3a6bd9', bgA: '#06101a', bgB: '#081626', glow: 0.26, haptic: null },
    frost:    { label: 'Стужа',       icon: '🧊', accent: '#bfe9ff', accent2: '#8fa8d9', bgA: '#0c1218', bgB: '#101823', glow: 0.22, haptic: null },
    rage:     { label: 'Ярость',      icon: '💢', accent: '#ff3b2f', accent2: '#ff8a3d', bgA: '#1c0705', bgB: '#2a0a06', glow: 0.42, haptic: 'rumble' },
    triumph:  { label: 'Триумф',      icon: '🏆', accent: '#ffd766', accent2: '#fff1b8', bgA: '#17130a', bgB: '#211a0c', glow: 0.4, haptic: 'tick' },
    sleepy:   { label: 'Дрёма',       icon: '😴', accent: '#a9b4d9', accent2: '#d9c2a9', bgA: '#0e0f16', bgB: '#13141d', glow: 0.14, haptic: null },
};

/** "calm|cozy|…" for prompts: every module asks for the same list. */
export const MOOD_IDS = Object.keys(MOODS);

export const WEATHER = { clear: '☀️', rain: '🌧️', storm: '⛈️', snow: '❄️', fog: '🌫️', ash: '🌋', wind: '🍃', blizzard: '🌨️', sandstorm: '🏜️' };
export const TIMES = { day: 'день', night: 'ночь', dusk: 'сумерки', dawn: 'рассвет' };

const KEYWORDS = {
    combat: ['sword', 'blade', 'strike', 'struck', 'slash', 'punch', 'kick', 'attack', 'fight', 'battle', 'parry', 'dodge', 'arrow', 'blood', 'wound', 'stab', 'shot', 'gun', 'fire at', 'lunges', 'clash',
        'меч', 'удар', 'бой ', 'битв', 'атак', 'рана', 'кровь', 'выстрел', 'клинок', 'парир', 'увернул'],
    romance: ['kiss', 'blush', 'lips', 'embrace', 'caress', 'heart races', 'love', 'tender', 'cuddle', 'hold hands', 'gaze into', 'whisper softly', 'darling', 'sweetheart',
        'поцел', 'румян', 'губ', 'объят', 'нежн', 'любл', 'ласк', 'милый', 'милая'],
    tension: ['tense', 'glare', 'threat', 'warn', 'danger', 'suspicious', 'trap', 'freeze', 'silence fell', 'heart pounding', 'nervous', 'growl', 'clench',
        'напряж', 'угроз', 'опасн', 'ловушк', 'замер', 'тревог', 'нервн', 'рычит'],
    horror: ['scream', 'corpse', 'rotting', 'shadow moved', 'creature', 'monster', 'eerie', 'dread', 'terror', 'ghost', 'whispering voices', 'flesh',
        'крик', 'труп', 'чудовищ', 'монстр', 'жутк', 'ужас', 'призрак', 'плоть'],
    mystery: ['strange', 'ancient', 'secret', 'rune', 'glyph', 'riddle', 'mysterious', 'magic', 'spell', 'arcane', 'glowing symbol', 'prophecy',
        'странн', 'древн', 'тайн', 'загадк', 'магия', 'заклин', 'руна', 'пророч'],
    sad: ['tears', 'cry', 'sob', 'grief', 'mourn', 'lonely', 'loss', 'funeral', 'sorrow', 'regret',
        'слёз', 'слез', 'плач', 'горе', 'одинок', 'потер', 'похорон', 'печал', 'сожал'],
    joy: ['laugh', 'grin', 'cheer', 'smile wide', 'dance', 'joke', 'delight',
        'смех', 'смеёт', 'улыб', 'танц', 'шутк', 'веселье', 'радост'],
    festive: ['festival', 'party', 'feast', 'fireworks', 'celebrat', 'toast to', 'parade', 'banquet',
        'праздн', 'пир', 'фейерверк', 'ярмарк', 'тост', 'банкет'],
    passion: ['moan', 'naked', 'nude', 'thrust', 'cock', 'pussy', 'nipple', 'grind', 'arches her back', 'arches his back', 'orgasm', 'fuck',
        'стон', 'голая', 'голый', 'член', 'киск', 'трах', 'сосок', 'соск', 'кончил', 'кончи'],
    playful: ['tease', 'wink', 'smirk', 'giggle', 'poke', 'mischie', 'flirt', 'pout', 'playful',
        'дразн', 'подмиг', 'хихик', 'шалов', 'флирт', 'игрив', 'надул'],
    dream: ['dream', 'floating', 'starlight', 'ethereal', 'surreal', 'drifting', 'weightless',
        'сон ', 'грёз', 'грез', 'сновиден', 'парит', 'невесом', 'призрачн'],
    gloom: ['grim', 'bleak', 'despair', 'ruins', 'gloomy', 'hopeless', 'decay', 'abandoned',
        'угрюм', 'мрачн', 'руин', 'безысход', 'заброшен', 'гнил'],
    uncanny: ['wrong', 'glitch', 'impossible', 'twisted', 'unnatural', 'does not blink', "doesn't blink", 'too wide', 'mirror',
        'неправильн', 'искаж', 'неестественн', 'не моргает', 'зеркал'],
    cozy: ['fireplace', 'hearth', 'blanket', 'tea', 'warm', 'candle', 'tavern', 'inn', 'cozy', 'soup', 'bed',
        'камин', 'очаг', 'плед', 'чай', 'тепл', 'свеч', 'таверн', 'уют'],
    epic: ['army', 'dragon', 'roar', 'legend', 'thunderous', 'throne', 'kingdom', 'titan', 'ascend', 'destiny',
        'армия', 'дракон', 'рёв', 'легенд', 'трон', 'королевств', 'судьб'],
};

const WEATHER_WORDS = {
    storm: ['thunderstorm', 'storm outside', 'гроза', 'раскаты грома', 'шторм', 'буря'],
    rain: ['rain falls', 'raining', 'raindrops', 'drizzle', 'downpour', 'wet streets', 'дождь', 'дождём', 'дождем', 'дождя', 'ливень', 'морось'],
    snow: ['snow', 'snowflake', 'снег'],
    blizzard: ['blizzard', 'метель', 'метелица', 'вьюга'],
    fog: ['fog', 'misty', 'mist hangs', 'haze', 'туман', 'дымк', 'мгла'],
    ash: ['ash falls', 'falling ash', 'пепел сып', 'падал пепел'],
};

const TIME_WORDS = {
    night: ['night sky', 'at night', 'midnight', 'night fell', 'moonlight', 'ночь', 'ночное небо', 'лунный свет', 'полночь'],
    dusk: ['sunset', 'dusk', 'evening', 'twilight', 'закат', 'сумерк', 'вечер'],
    dawn: ['dawn', 'sunrise', 'morning light', 'рассвет', 'утро', 'утренн'],
    day: ['noon', 'midday', 'sunlight', 'afternoon', 'полдень', 'днём', 'солнечн'],
};

const EVENT_WORDS = {
    hit: ['punch', 'struck', 'slams', 'slammed', 'kicks', 'hits him', 'hits her', 'hits you', 'impact', 'crash into', 'удар', 'врезал', 'бьёт', 'пнул'],
    blood: ['blood spurt', 'bleeding', 'blood sprays', 'stabbed', 'кровь хлын', 'истекает кровью', 'пронзил'],
    explosion: ['explosion', 'explodes', 'blast', 'boom', 'взрыв', 'взорвал'],
    lightning: ['lightning', 'thunder crack', 'молния', 'раскат грома'],
    kiss: ['kiss', 'kisses', 'kissed', 'поцел', 'целует'],
    magic: ['spell', 'casts', 'glowing runes', 'magic surges', 'заклинан', 'колдует', 'магия вспых'],
    heartbeat: ['heart pounding', 'heartbeat', 'heart races', 'сердце колот', 'сердцебиен'],
    fire: ['bursts into flame', 'catches fire', 'fireball', 'flames roar', 'вспыхивает плам', 'загорел', 'огненный шар'],
    ice: ['freezes solid', 'ice spreads', 'frost creeps', 'покрывается льдом', 'замерза'],
    water: ['splash', 'plunges into', 'wave crashes', 'всплеск', 'ныряет', 'волна накры'],
    smoke: ['smoke bomb', 'smoke fills', 'cloud of smoke', 'дымовая', 'клубы дыма'],
    heal: ['wound closes', 'healing light', 'heals', 'рана затягива', 'исцеля'],
    poison: ['poisoned', 'venom', 'toxic fumes', 'отравлен', 'яд растека'],
    shatter: ['shatters', 'glass breaks', 'window explodes', 'разбивается вдребезги', 'осколки'],
    gunshot: ['gunshot', 'fires the gun', 'pulls the trigger', 'выстрел', 'спускает курок'],
    slash: ['slashes', 'blade cuts', 'sword swings', 'рубит', 'взмах клинка', 'полоснул'],
    quake: ['ground shakes', 'earthquake', 'the floor trembles', 'земля дрожит', 'землетряс'],
    coins: ['coins spill', 'tosses a purse', 'gold clinks', 'монеты рассып', 'звон монет'],
    confetti: ['confetti', 'fireworks', 'конфетти', 'фейерверк'],
    dark: ['shadows surge', 'darkness swallows', 'dark magic', 'тьма сгуща', 'тёмная магия'],
    holy: ['holy light', 'divine light', 'blessing', 'священный свет', 'благословен'],
    stars: ['level up', 'triumphant', 'eureka'],
};

// Location labels are short. Prefer the head of the phrase: "улица у дома"
// is outdoors and "зал с видом на парк" isn't.
const room = /(?<!\p{L})(?:комнат\p{L}*|зал[аеуы]?|холл\p{L}*|таверн\p{L}*|дом[аеу]?|библиотек\p{L}*|кухн\p{L}*|спальн\p{L}*|пещер\p{L}*|замок|кафе|магазин\p{L}*|офис\p{L}*|квартир\p{L}*|коридор\p{L}*|подвал\p{L}*|помещени\p{L}*|внутрь|room|hall|tavern|inn|house|chamber|library|kitchen|bedroom|office|cave|castle|inside|indoors?)(?!\p{L})/iu;
const openAir = /(?<!\p{L})(?:улиц\p{L}*|переул\p{L}*|площад[ьи]|двор[аеу]?|парк[аеу]?|сквер[аеу]?|лес[аеу]?|сад[ауе]?|пол[ея]|пляж[аеу]?|берег\p{L}*|набережн\p{L}*|троп[аеуы]|дорог[аеуы]|мост[ауе]?|балкон[аеу]?|крыльцо|открыт\p{L}* воздух\p{L}*|наружу|street|square|park|forest|woods|beach|path|road|bridge|balcony|outside|outdoors?)(?!\p{L})/iu;
const hypothetical = /(?:может|если|хоч|собира|прид[её]тся|можно|could|would|might|if |don't|didn't|не |not )/iu;
const movement = /(?<!\p{L})(?:(?:выш(?:ел|ла|ли)|выход(?:ит|ят)|вош(?:[её]л|ла|ли)|заш(?:[её]л|ла|ли)|входит|ступил[аи]?|оказал(?:ся|ась|ись)) (?:в |на |(?=наружу|внутрь|из ))|(?:went|stepped|walked|stepped out|walked out|steps|goes) (?:in(?:to)? |on(?:to)? )?|entered )/gu;

function coverFor(place, fallback) {
    const inside = place.search(room);
    const outside = place.search(openAir);
    if (outside < 0 && inside < 0) return fallback;
    return inside >= 0 && (outside < 0 || inside < outside);
}

function coverInProse(t, previous) {
    let result = previous;
    for (const sentence of t.split(/[.?!;\n]/u)) {
        if (hypothetical.test(sentence)) continue;
        for (const match of sentence.matchAll(movement)) {
            const tail = sentence.slice(match.index + match[0].length).split(/[,—:]/u)[0];
            // "Вышла из кафе на площадь" describes the destination, not the café.
            const dest = tail.replace(/^из .{1,40}? (?:в|на) /u, '');
            if (!dest.startsWith('из ')) result = coverFor(dest.split(/\s+/u).slice(0, 4).join(' '), result);
        }
    }
    return result ?? coverFor(t, false);
}

// Strip drafts, control blocks and OOC lines before any visible reaction.
function story(text) {
    return visibleText(text).toLowerCase().replace(/^\s*(?:\[\s*🕐|[\[(]*(?:ooc|оос|вне роли)\s*[:：\])]).*$/gmu, '')
        .replace(/\b(?:no|never|not|without|didn't|doesn't)\s+\S+|(?<!\p{L})(?:не|никакого|без)\s+\S+/gu, '');
}

function eventsIn(t) {
    return t ? Object.entries(EVENT_WORDS).filter(([, words]) => pattern(words).test(t)).map(([key]) => key) : [];
}

export function sceneEvents(text) {
    return eventsIn(story(text));
}

// Words match at a word start ("tea" must not hit "instead"), Cyrillic included.
const regexCache = new WeakMap();
function pattern(words) {
    let regex = regexCache.get(words);
    if (!regex) {
        const choices = words.map(w => w.replace(/[.*+?^$()|[\]\\]/g, '\\$&')).join('|');
        regex = new RegExp('(?:^|[^\\p{L}])(?:' + choices + ')', 'gu');
        regexCache.set(words, regex);
    }
    regex.lastIndex = 0;
    return regex;
}

function best(text, table) {
    let top = null;
    let score = 0;
    if (!text) return { key: top, score };
    for (const [k, words] of Object.entries(table)) {
        const s = text.match(pattern(words))?.length ?? 0;
        if (s > score) { score = s; top = k; }
    }
    return { key: top, score };
}

/** Instant scene guess from raw text. */
export function heuristicScene(text, previous = null) {
    const t = story(text);
    const mood = best(t, KEYWORDS);
    const weather = /(?:если|может|обещают|прогноз|forecast|might|could|would) /iu.test(t) ? {} : best(t, WEATHER_WORDS);
    const time = best(t, TIME_WORDS);
    const events = eventsIn(t);
    const prev = previous || {};
    return {
        mood: mood.score >= 2 ? mood.key : (mood.score === 1 && !prev.mood ? mood.key : prev.mood || 'calm'),
        intensity: Math.min(1, 0.35 + mood.score * 0.12),
        weather: weatherAt(weather.key || prev.weather || 'clear', null, null, t),
        time: time.score ? time.key : (prev.time || 'day'),
        indoor: coverInProse(t, prev.indoor),
        location: prev.location || '',
        events,
        source: 'heuristic',
    };
}

/** Prompt for the helper model. Kept tiny so it costs almost nothing. */
export function scenePrompt({ message, state, previous, user, char }) {
    return `You classify the current moment of a roleplay between ${user} and ${char} for an app that adapts its visuals to the scene.

${state ? `Story state card:\n<state>\n${state}\n</state>\n\n` : ''}Previous scene: ${previous ? JSON.stringify({ mood: previous.mood, weather: previous.weather, time: previous.time, location: previous.location }) : 'unknown'}

Latest message:
<message>
${message}
</message>

Answer with ONE line of minified JSON, nothing else:
{"mood":"${MOOD_IDS.join('|')}","intensity":0.0-1.0,"weather":"${Object.keys(WEATHER).join('|')}","time":"day|night|dusk|dawn","indoor":true|false,"location":"2-4 words in Russian","events":[${Object.keys(EVENT_WORDS).map(e => `"${e}"`).join('|')}],"changed":true|false}
"changed" = the location or situation clearly changed compared to the previous scene. "events" = only things that physically happen in THIS message (usually empty). Keep weather/time from the previous scene unless the message changes them.`;
}

export function parseSceneJson(text, previous = {}) {
    if (!text) return null;
    const m = withoutDrafts(text).match(/\{[\s\S]*\}/);
    if (!m) return null;
    try {
        const o = JSON.parse(m[0]);
        // The world clock can advance without a helper report. Preserve the
        // atmosphere, but never replay an event or assume rain inside a new room.
        const location = (typeof o.location === 'string' ? o.location : previous.location || '').trim().slice(0, 100);
        const moved = location && location !== previous.location;
        const choice = (values, key, fallback) => [o[key], previous[key]].find(value =>
            typeof value === 'string' && Object.hasOwn(values, value)) ?? fallback;
        const intensity = Number(o.intensity ?? previous.intensity);
        const scene = {
            mood: choice(MOODS, 'mood', 'calm'),
            intensity: Number.isFinite(intensity) ? Math.max(0, Math.min(1, intensity)) : 0.5,
            weather: choice(WEATHER, 'weather', 'clear'),
            time: choice(TIMES, 'time', 'day'),
            indoor: typeof o.indoor === 'boolean' ? o.indoor : moved ? coverFor(location, true) : Boolean(previous.indoor),
            location,
            events: Array.isArray(o.events) ? o.events.filter(e => typeof e === 'string' && Object.hasOwn(EVENT_WORDS, e)) : [],
            changed: Boolean(o.changed),
            source: 'llm',
        };
        const clock = o.clock ?? previous.clock;
        if (typeof clock === 'string' && /^\d{4}-\d\d-\d\dT\d\d:[0-5]\d/.test(clock) && daylight(clock)) {
            scene.clock = clock.slice(0, 16);
            if (o.clock && !Object.hasOwn(TIMES, o.time)) scene.time = daylight(clock);
        }
        if (o.direction && typeof o.direction === 'object') {
            for (const field of ['objects','art']) if (o[field] != null) o.direction[field] ??= o[field];
        }
        if (o.direction) Object.defineProperty(scene, 'direction', { value: o.direction });
        return scene;
    } catch {
        return null;
    }
}

/** Which ambient particle layers a scene gets. */
export function ambientFor(scene) {
    const layers = [];
    if (!scene.indoor) {
        if (scene.weather === 'rain') layers.push('rain');
        if (scene.weather === 'storm') layers.push('storm');
        if (scene.weather === 'snow') layers.push('snow');
        if (scene.weather === 'ash') layers.push('ash');
        if (scene.weather === 'fog') layers.push('fog');
        if (scene.weather === 'wind') layers.push('wind');
        if (scene.weather === 'blizzard') layers.push('blizzard');
        if (scene.weather === 'sandstorm') layers.push('sandstorm');
        if (scene.time === 'night' && scene.weather === 'clear') layers.push(scene.mood === 'romance' || scene.mood === 'calm' ? 'fireflies' : 'stars');
    }
    switch (scene.mood) {
        case 'cozy': layers.push('embers'); break;
        case 'romance': layers.push('petals'); break;
        case 'mystery': layers.push('sparkles'); break;
        case 'epic': layers.push('embers'); break;
        case 'horror': layers.push('fog'); break;
        case 'sad': if (!layers.length) layers.push('dust'); break;
        case 'passion': layers.push('embers'); break;
        case 'playful': layers.push('sparkles'); break;
        case 'dream': layers.push('fireflies'); break;
        case 'gloom': layers.push('dust'); break;
        case 'uncanny': layers.push('fog'); break;
        case 'festive': layers.push('confetti'); break;
        case 'noir': if (!layers.length) layers.push('smoke'); break;
        case 'neon': if (!layers.length) layers.push('sparkles'); break;
        case 'sacred': layers.push('motes'); break;
        case 'nightmare': layers.push('smoke'); break;
        case 'wild': if (!layers.length) layers.push(scene.indoor ? 'dust' : 'leaves'); break;
        case 'abyss': layers.push('bubbles'); break;
        case 'frost': if (!layers.length) layers.push('sparkles'); break;
        case 'rage': layers.push('embers'); break;
        case 'triumph': layers.push('motes'); break;
        case 'sleepy': layers.push('dust'); break;
        default: if (scene.indoor && !layers.length) layers.push('dust');
    }
    return [...new Set(layers)].slice(0, 2);
}

export function describeScene(scene) {
    if (!scene) return '';
    const parts = [];
    if (scene.location) parts.push(scene.location);
    if (scene.time && scene.time !== 'day') parts.push(TIMES[scene.time]);
    if (scene.weather && scene.weather !== 'clear') parts.push(WEATHER[scene.weather]);
    return parts.join(' · ');
}
