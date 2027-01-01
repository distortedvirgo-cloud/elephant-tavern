import { placeKey } from './place-history.js';

// Map labels are canonical. Compare words (including numbers), allowing
// ordinary Russian case endings, never a substring such as Dock 1 in Dock 12.
const clean = value => typeof value === 'string' && !/[<>{}\n\r]/u.test(value)
    && /[\p{L}\p{N}]/u.test(value) && !/^(?:none|null|unknown|нет|неизвестно)$/iu.test(value.trim())
    ? value.trim().replace(/\s+/gu,' ').slice(0,40) : '';
const words = text => placeKey(text).match(/[\p{L}\p{N}]+/gu) || [];
// Fold common adjective/plural endings and the fleeting vowel in forms
// like «переулок / переулка». Keep short names, scripts and digits distinct.
const stem = word => word
    .replace(/^([а-я]{3,}?)(?:ого|его|ему|ому|ыми|ими|ами|ями|ой|ая|яя|ей|ую|юю|ий|ый|ое|ее|ые|ие|ых|их|ым|им|ах|ам|ом|ем|[ьияыуаею])$/u, '$1')
    .replace(/^([а-я]{2,}[бвгджзклмнпрстфхцчшщ])[ое]к$/u, '$1к');
const nameKey = text => words(text).map(stem).join(' ');
const held = /(?:ещё|еще) (?:не|в пути)|не (?:успе|дош|добра|достиг|вош|доеха|пуст|пропуст|смог)|не до(?:йдя|ехав)|по пути к|на пути в|преградил|перекрыт|развернул|still (?:on|en) route|still ahead|before (?:you|we) (?:reach|arrive)|haven't reached|turn(?:s|ed)? you back|block(?:s|ed)? (?:your|the) way/iu;
const possible = /(?:^| )(?:если|когда нибудь|надеешься|собираешься|представляешь|хочешь|сможешь|можешь|ждет|ожидает|возможно|вероятно|наверное|якобы|будто|сказал[аи]? что|говорит что|if|wish|imagine|might|could|would|will|can|maybe|awaits|perhaps|probably|said that|says that)(?: |$)/u;
const actor = /(?:^| )(?:ты|вы|мы|you|we) /u;
const qualifiers = /^(?:(?:уже|наконец|теперь|вскоре|вновь|снова|окончательно|finally|already|now|at last|have|had|just) )+/u;
const arrived = /^(?:(?:доше?л|доехал|добрал|прише?л|прибыл|вернул|оказал|воше?л|заше?л|выше?л|ступил|достиг|попал|приехал|остановил|переместил)[аи]?(?:ся|сь)?|входишь|входите|возвращаешься|возвращаетесь|оказываешься|оказываетесь|добираешься|добираетесь|стоишь|стоите|находишься|находитесь)(?: |$)/u;
const reached = /^(?:reach(?:ed)?|arrived?|enter(?:ed)?|return(?:ed)?|stepped|step|stand|stood|find yourself|made it|(?:are|were|re) (?:now )?(?:at|in|inside|on)|в|во|у|на|под|перед)(?: |$)/u;
const stop = /(?:^| )(?:тебя|вас|нас|you|us) (?:остановил[аи]?|останавлива(?:ет|ют)|задержал[аи]?|перехватил[аи]?|встретил[аи]?|встреча(?:ет|ют)|высадил[аи]?|доставил[аи]?|were stopped|were met|are stopped)(?: |$)/u;
const notThere = /^(?:пути|дороге|подходе|полпути|схемой|картой|рисунком|из|от|мимо|не|бы|по пути|the way|your way|past|near|towards?|outside|before|from|out of)(?: |$)/u;
const fronted = /^(?:в|на|у|внутри|at|in|inside) .+ (?:тебя|тебе|тобой|вас|вам|вами|твой|твою|ваш|you|your) /u;

// Never treat the timestamp footer, dialogue, a plan or the player's own
// request as evidence. Keep a quoted place name after a preposition.
export function travelProse(reply) {
    return String(reply || '').replace(/\[\s*🕐[^\]]*\]|^\s*[—–]\s.*$/gmu,'')
        .replace(/«[^»]*»|“[^”]*”|‘[^’]*’|"[^"]*"/gu,(s,i,all) =>
            /(?:^|\s)(?:в|на|у|до|к|in|at|to|into) $/iu.test(all.slice(Math.max(0,i-8),i)) ? s.slice(1,-1) : '');
}

function reachedPlace(line, player, labels, witnessed) {
    const text = words(line).join(' ');
    if (line.includes('?')) return null;
    const person = actor.exec(text);
    const named = player ? (' ' + text + ' ').indexOf(' ' + player + ' ') : -1;
    const before = text.slice(0, person?.index ?? Math.max(0,named)).trim();
    const after = person ? text.slice(person.index + person[0].length)
        : named >= 0 ? text.slice(named + player.length + 1) : '';
    const verb = after.replace(qualifiers, '');
    const action = arrived.exec(verb) || reached.exec(verb);
    // “You entered the tower, where she might be waiting” is an arrival.
    // “If you entered …” and “she awaits you in the tower” are not.
    if (possible.test(action ? before : text)) return null;
    if (!action && !stop.test(text) && !(witnessed && fronted.test(text) && !held.test(text))) return null;
    const elapsed = duration(before);
    const where = action ? verb.slice(action[0].length) : text;
    const tokens = where.split(' ',15);
    const keys = tokens.map(stem);
    if (action && /^(?:\S+ ){0,2}(?:(?:через|in) (?:\S+ ){1,3})?(?:если|if|только через|лишь через)(?: |$)/u.test(where)) return null;
    for (let i=0; i<Math.min(tokens.length,5); i++) {
        for (let end=Math.min(tokens.length,i+10);end>i;end--) {
            const at = labels.get(keys.slice(i,end).join(' '));
            if (at) {
                if (action && possible.test(tokens.slice(0,i).join(' '))) return null;
                if (tokens[end] === 'если' || tokens[end] === 'if') return null;
                // Only a bare time span immediately after the stop describes
                // this leg. A train leaving in two hours is still in the future.
                const tail = action && tokens.length < 15 ? tokens.slice(end).join(' ') : '';
                return { at, elapsed:elapsed || duration(tail) };
            }
        }
        if (action && i > 0 && ['к','до','под','по','towards','to'].includes(tokens[i])) return null;
        if (notThere.test(tokens.slice(i).join(' '))) return null;
    }
    // A translated label may not appear verbatim in the original narration.
    // In that case the tracker must identify the stop in this same clause.
    return { text:where, elapsed, arrived:/^(?:на месте|у цели|прибыли|прибыл[аи]?|arrived|have arrived)$/u.test(verb) };
}

// In “you crossed the bridge and entered the square” the last verb shares
// the same subject. Do not carry it into another speaker's sentence.
function finalStop(clause, player, labels, witnessed) {
    const first = reachedPlace(clause, player, labels, witnessed);
    if (clause.includes('?') || !/\s(?:и|затем|and|then)\s/iu.test(clause)) return first;
    const parts = clause.split(/\s+(?:и затем|и|затем|and then|and|then)\s+/iu);
    const lead = words(parts[0]).join(' ');
    if (possible.test(lead) || !actor.test(lead) && !(player && (' ' + lead + ' ').includes(' ' + player + ' '))) return first;
    if (/[,;:]|\s(?:как|она|он|she|he|while)\s/iu.test(parts[0])) return first;
    for (const part of parts.slice(1).reverse()) {
        if (/^(?:на|во?|у|под|перед)\s/iu.test(part)) continue;
        const next = reachedPlace('ты ' + part, player, labels, witnessed);
        if (next?.at || next?.arrived) return { ...next, elapsed:next.elapsed || first?.elapsed };
    }
    return first;
}

function duration(line) {
    if (!line) return 0;
    const span = line.replace(/^(?:а|и|затем|ровно|всего|then|just) /u,'').replace(/ (?:пути|ходьбы|езды|of travel)$/u,'');
    if (/^(?:(?:через|спустя) полчаса|after half an hour|half an hour later)$/u.test(span)) return 30;
    if (/^(?:(?:через|спустя) час|after an hour|an hour later)$/u.test(span)) return 60;
    const m = span.match(/^(?:через|спустя|after|in) (?:еще )?(\d{1,4})\s*(минут[уы]?|час(?:а|ов)?|minutes?|hours?)$/u)
        || span.match(/^(\d{1,4}) (minutes?|hours?) later$/u);
    if (!m) return 0;
    const elapsed = Number(m[1]) * (/час|hour/iu.test(m[2]) ? 60 : 1);
    return elapsed <= 1440 ? elapsed : 0;
}

// The grammatical subject of an arrival is sometimes the vehicle. Require
// evidence of a passenger and the actual stop. Seeing the last train arrive
// or intending to catch it does not put the player on it.
const transport = /(?:^| )(поезд|электричка|автобус|машина|такси|самолет|корабль|катер|лодка|паром|судно|вагон|трамвай|карета|дирижабль|train|bus|car|taxi|plane|ship|boat|ferry|carriage|tram|airship) (?:вош(?:ел|ла|ло)|прибыл[ао]?|подош(?:ел|ла|ло)|причалил[ао]?|въехал[ао]?|остановил(?:ся|ась|ось)|arrived|entered|reached|docked|pulled in(?:to)?|stopped) (.+)$/u;
const disembarked = /(?:^| )(?:без (?:тебя|вас)|не (?:успел|сел|пустил|пропустил)[аи]?|на берегу|сошел|сошла|остал(?:ся|ась|ись)|смотришь|наблюдаешь|другой|другая|чужой|without you|you missed|you stayed|you watched|you watch|you saw|on shore|another)(?: |$)/u;

function vehicleStop(clause, ride, labels) {
    if (!ride || clause.includes('?')) return;
    const line = words(clause).join(' ');
    const vehicle = transport.exec(line);
    if (!vehicle || possible.test(line) || held.test(line)) return;
    const [,kind,tail] = vehicle;
    if (!words(ride).some(w => stem(w) === stem(kind)) && !/(?:^| )(?:на борт[у]?|на палубе|aboard|on board)(?: |$)/u.test(ride)) return;
    const destination = tail.replace(/^(?:(?:в|на|под|у|к|ко|at|in|to|the) ){0,2}/u,'').split(' ',10).map(stem);
    for (let n = destination.length; n > 0; n--) {
        const at = labels.get(destination.slice(0,n).join(' '));
        if (at) return {at, elapsed:duration(line.slice(0,vehicle.index))};
    }
}

function passenger(prose, input, from) {
    const text = words(prose).join(' ');
    if (disembarked.test(text)) return '';
    const boarding = /(?:^| )(?:ты|вы|you) (?:уже )?(?:(?:сел[аи]?|сели|поднял(?:ся|ась|ись)|ехал[аи]?|едешь|плыл[аи]?|плывешь|летел[аи]?|спал[аи]?|проснул(?:ся|ась|ись)) (?:на|в)|(?:boarded|are aboard|rode|woke up in|slept on)(?: the)?) (?:на |the )?(?:[а-яa-z]+ )?[а-яa-z]+/u;
    for (const sentence of prose.split(/[.!,;?\n]/u)) {
        const part = words(sentence).join(' ');
        if (possible.test(part)) continue;
        const aboard = boarding.exec(part);
        if (aboard) return aboard[0].trim();
    }
    const line = travelProse(input).replace(/[*_]/gu,'').trim().toLowerCase().replaceAll('ё','е');
    if (/[?？]|(?:^| )не |(?:хочу|если|might|hope to|try to) /u.test(line)) return '';
    const action = /(?:^|[.!,]\s*| и | and )(?:я |i )?(?:сажусь (?:в|на)|поднимаюсь на|еду в|плыву на|лечу на|board|ride|climb aboard|get on) ([^.,!?\n]{1,48})/iu.exec(line);
    if (action) return action[0].trim();
    return words(from).length === 1 ? placeKey(from) : '';
}

export function resolveTravel(state, { journey, report, trackerLine, reply, playerText, userName, interrupted }) {
    const from = state.location || '';
    const at = clean(journey && report?.journey?.at);
    const current = clean(trackerLine?.location);
    const reported = clean(report?.location_ru);
    const proposed = at || (journey && reported) || current || reported;
    const unchanged = { location:from };
    if (!journey && (!proposed || [current,reported].every(p => !p || placeKey(p) === placeKey(from)))) return unchanged;

    const path = journey?.path || [];
    const labels = new Map();
    for (const label of [reported,current,at,...path,from]) if (label) labels.set(nameKey(label),label);
    const prose = travelProse(reply);
    const player = words(userName).join(' ');
    const evidence = at ? report?.journey?.quote : report?.location_quote;
    const quote = typeof evidence === 'string' ? evidence.replace(/^\[\d{1,2}\]\s*/u,'').trim() : '';
    const exact = quote.length >= 5 && quote.length <= 240 && prose.includes(quote);
    const vehicle = transport.test(words(prose).join(' '));
    const ride = vehicle ? passenger(prose,playerText,from) : '';
    let location;
    let elapsed = 0;
    const reachedStops = [];
    // A later actual stop supersedes an earlier one, not a later mention.
    for (const clause of prose.match(/[^.!?\n]+[.!?]?/gu) || []) {
        const witnessed = exact && (clause.includes(quote) || quote.includes(clause.trim()));
        let match = finalStop(clause, player, labels, witnessed);
        if (!match?.at && !interrupted && !journey?.explore && (witnessed || !quote)) {
            match = vehicleStop(clause,ride,labels) ?? match;
        }
        if (!match) continue;
        const translated = match.text && /[а-я]/iu.test(proposed) !== /[а-я]/iu.test(match.text);
        const anchored = witnessed || (!at && !quote && reported && !interrupted);
        let identified = match.at;
        if (anchored && path.includes(proposed) && !path.includes(identified) && identified === current) identified = proposed;
        if (!identified && translated && anchored) identified = proposed;
        if (!identified && match.arrived && journey && !journey.explore && !interrupted && !held.test(prose)) identified = path.at(-1);
        if (!identified) continue;
        const destination = labels.get(nameKey(identified)) || identified;
        if (destination === location) continue;
        location = destination;
        reachedStops.push(location);
        const interval = match.elapsed || 0;
        elapsed = interval && elapsed + interval <= 1440 ? elapsed + interval : 0;
    }
    if (!location) {
        // Legacy reports without route evidence still drive ordinary scenes.
        // On a map action, uncertainty means staying at the last known stop.
        if (journey || vehicle || interrupted || held.test(prose) || (quote && !exact)) return unchanged;
        const name = ' ' + nameKey(proposed) + ' ';
        if ((' ' + nameKey(reply) + ' ').includes(name)) {
            if (!(' ' + nameKey(prose) + ' ').includes(name)) return unchanged;
            if (possible.test(words(prose).join(' ')) || words(prose).some(w => arrived.test(w) || reached.test(w) && /^[a-z]/u.test(w))) return unchanged;
        }
        location = proposed;
    }
    if (placeKey(location) === placeKey(from)) return unchanged;
    const index = path.indexOf(location);
    const legs = index > 0 && journey?.legs?.slice(0,index);
    const estimate = legs?.length && legs.every(Boolean) ? legs.reduce((a,b) => a+b,0) : 0;
    const via = index > 0 ? path.slice(1,index) : reachedStops.slice(0,-1).filter(p => p !== from && p !== location);
    const passage = via.length ? { from, via, to:location } : undefined;
    return { location, passage, elapsed, estimate, moved:true, partial:journey && index !== path.length - 1 };
}
