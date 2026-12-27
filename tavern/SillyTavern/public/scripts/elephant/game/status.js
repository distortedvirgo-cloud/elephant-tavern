import { render as renderPrompt } from './prompts.js';
/*
 * Elephant Game — conditions (statuses): stunned, bound, poisoned, hypnotised…
 *
 * One catalogue for the hero, for characters in the story and for fighters in an encounter.
 * A condition says what its holder CANNOT do, and the engine and the narrator both obey it:
 * a stunned foe does not strike, a bound one does not walk away, a poisoned hero rolls worse.
 * Pure functions; holders are any object with a `statuses` array of { id, left, by }.
 *
 * `left` counts rounds inside an encounter and story turns outside it (one round = one turn).
 */

/*
 * block: 'act'    — cannot do anything physical (no attack, no defence, no leaving)
 *        'move'   — cannot use arms or go anywhere, but can speak
 *        'attack' — will not attack (charmed, terrified)
 * mod:   penalty to every roll of the hero / to an enemy's blows
 * dot:   damage per round to a fighter's bar; for the hero it drains energy every few turns
 * open:  blows against the holder come easier and land harder
 */
export const STATUSES = {
    stunned:    { noun: 'оглушение', ru: 'оглушён', fem: 'оглушена', icon: '💫', block: 'act', timerOnly: true, open: true, left: 2, can: 'nothing for a moment: reeling, cannot strike, defend or run', cure: 'проходит само' },
    paralyzed:  { noun: 'паралич', ru: 'парализован', fem: 'парализована', icon: '🧊', block: 'act', timerOnly: true, open: true, left: 3, can: 'only breathe and perceive; cannot move, act or speak', cure: 'по окончании эффекта' },
    asleep:     { noun: 'сон', ru: 'спит', fem: 'спит', icon: '💤', block: 'act', timerOnly: true, open: true, left: 4, can: 'only breathe and show involuntary reflexes; cannot wake or speak for the full duration', cure: 'по окончании эффекта' },
    bound:      { noun: 'путы', ru: 'связан', fem: 'связана', icon: '⛓', block: 'move', open: true, left: 5, can: 'only talk, look and strain against the bonds: cannot use the arms, strike, or go anywhere', cure: 'вырваться или развязать' },
    charmed:    { noun: 'гипноз', ru: 'под гипнозом', fem: 'под гипнозом', icon: '🌀', block: 'attack', timerOnly: true, left: 4, can: 'act only in a daze: does not attack, follows simple suggestions from whoever holds the charm, cannot plan or leave on their own', cure: 'по окончании эффекта' },
    frightened: { noun: 'страх', ru: 'напуган', fem: 'напугана', icon: '😱', block: 'attack', left: 3, can: 'back away, cower, plead or bolt if there is a way out: cannot bring themselves to attack', cure: 'проходит само' },
    blinded:    { noun: 'слепота', ru: 'ослеплён', fem: 'ослеплена', icon: '🙈', mod: -2, open: true, left: 2, can: 'act, but blindly: swings wild, cannot aim or follow movement', cure: 'проходит само' },
    weakened:   { noun: 'слабость', ru: 'ослаблен', fem: 'ослаблена', icon: '🥀', mod: -1, left: 5, can: 'act, but slowly and without strength', cure: 'отдых' },
    poisoned:   { noun: 'яд', ru: 'отравлен', fem: 'отравлена', icon: '☠️', mod: -1, dot: 6, left: 12, can: 'act, but sick and getting worse: sweat, cramps, blurred sight', cure: 'лечение или противоядие' },
    bleeding:   { noun: 'кровотечение', ru: 'кровоточит', fem: 'кровоточит', icon: '🩸', dot: 8, left: 8, can: 'act, but losing blood: weaker every minute until the wound is bound', cure: 'перевязать' },
    drunk:      { noun: 'опьянение', ru: 'пьян', fem: 'пьяна', icon: '🍺', mod: -1, left: 10, can: 'act, but clumsy, loud and careless', cure: 'время, сон' },
    aroused:    { noun: 'возбуждение', ru: 'возбуждён', fem: 'возбуждена', icon: '💗', mod: -1, left: 4, can: 'act, but flushed, distracted and short of breath', cure: 'проходит само' },
};
export const STATUS_IDS = Object.keys(STATUSES);
/** Loose words a model may use → catalogue ids. */
const ALIASES = { stun: 'stunned', dazed: 'stunned', knocked: 'stunned', paralysed: 'paralyzed', paralysis: 'paralyzed', frozen: 'paralyzed', sleep: 'asleep', sleeping: 'asleep', unconscious: 'asleep', tied: 'bound', restrained: 'bound', webbed: 'bound', pinned: 'bound', grappled: 'bound', hypnotized: 'charmed', hypnotised: 'charmed', hypnosis: 'charmed', charm: 'charmed', mind_control: 'charmed', fear: 'frightened', scared: 'frightened', terrified: 'frightened', blind: 'blinded', weak: 'weakened', cursed: 'weakened', poison: 'poisoned', venom: 'poisoned', bleed: 'bleeding', intoxicated: 'drunk', lust: 'aroused', aphrodisiac: 'aroused' };
export const statusId = (x) => { const k = String(x || '').trim().toLowerCase().replace(/[\s-]+/g, '_'); return Object.hasOwn(STATUSES, k) ? k : (Object.hasOwn(ALIASES, k) ? ALIASES[k] : null); };

export const MAX_STATUS_TURNS = 30;
const MAX_CUSTOM_PER_HOLDER = 4;
const labelText = value => typeof value === 'string'
    ? value.normalize('NFKC').replace(/[^\p{L}\p{N} -]+/gu, ' ').replace(/\s+/gu, ' ').trim().slice(0, 40).trim() : '';
const effectText = value => typeof value === 'string' ? value.replace(/[<>{}\[\]\u0000-\u001f]/gu, ' ').replace(/\s+/gu, ' ').trim().slice(0, 180).trim() : '';
const statusKey = value => labelText(value).toLowerCase().replace(/ё/gu, 'е').replace(/[ -]+/gu, '-');
export const modelDuration = value => Number.isInteger(value) && value > 0 ? Math.min(value, MAX_STATUS_TURNS) : null;

/** Custom descriptors live on an entry, not in the shared catalogue or in other chats. */
export function customStatus(change) {
    if (change?.id !== 'custom') return null;
    const label = labelText(change.name_ru);
    const key = statusKey(label);
    const effect = effectText(change.effect_en);
    const turns = modelDuration(change.turns);
    if (!key || !effect || !turns) return null;
    return { id: `custom:${key}`, label, effect, effectRu: effectText(change.effect_ru), turns };
}

const abilityStatuses = Object.freeze({
    whisper: { noun: 'Мыслеречь', icon: '💭', left: 5, can: 'exchange deliberate thoughts privately with the caster while conscious. No mind reading. Bystanders cannot hear either side' },
    empathy: { noun: 'Эмпатия', icon: '💗', left: 4, can: 'transmit the strongest current emotion to the caster without revealing its cause, memories or secrets' },
    mirror: { noun: 'Зеркало', icon: '🪞', left: 3, can: 'mirror the caster’s gestures and facial expressions when seen and physically possible' },
    tongues: { noun: 'Общий язык', icon: '🌐', left: 6, can: 'understand the caster and be understood by them in their own languages. Keep dialogue in the original language' },
    silence: { noun: 'Печать тишины', icon: '🔇', left: 3, can: 'communicate only without sound' },
    truth: { noun: 'Печать правды', icon: '⚖️', left: 4, can: 'say only what they believe true or remain silent. No extra knowledge' },
    hypnosis: { noun: 'Гипноз', icon: '🌀', block: 'attack', left: 4, get can() { return renderPrompt('ability_hypnosis'); } },
    paralysis: { noun: 'Паралич', icon: '🧊', block: 'act', left: 3, open: true, can: 'perceive, but cannot move, speak, act or defend physically' },
    shift: { noun: 'Сдвиг сознания', icon: '🌫️', left: 5, get can() { return renderPrompt('ability_shift'); } },
    phantom: { noun: 'Фантом', icon: '👁️', left: 4, can: 'perceive the private illusion below, which cannot physically interact with anything and nobody else perceives' },
    dream: { noun: 'Навеянный сон', icon: '💤', block: 'act', left: 3, open: true, can: 'sleep and remain silent until the effect expires' },
    dread: { noun: 'Волна ужаса', icon: '😱', block: 'attack', left: 4, can: 'defend, flee, or talk, but cannot attack while afraid' },
    tether: { noun: 'Ментальный якорь', icon: '⚓', left: 4, can: 'act or talk in the current area, but cannot leave it by choice' },
    veil: { noun: 'Пелена', icon: '🌁', left: 4, mod: -1, can: 'act while struggling to see details clearly; exact tasks become harder' },
    echo: { noun: 'Зацикленный звук', icon: '🔉', left: 4, can: 'believe the last salient sound repeats, but can still notice and act on new events' },
    lapse: { noun: 'Провал памяти', icon: '🕳️', left: 5, can: 'act independently, but the last discrete witnessed event immediately before the cast is temporarily unavailable to memory; do not erase older memories or ignore new evidence' },
});
const abilityDefinition = id => typeof id === 'string' && id.startsWith('ability:') && Object.hasOwn(abilityStatuses, id.slice(8)) ? abilityStatuses[id.slice(8)] : null;

export function definition(entry) {
    const id = typeof entry === 'string' ? entry : entry?.id;
    if (Object.hasOwn(STATUSES, id)) return STATUSES[id];
    const ability = abilityDefinition(id);
    if (ability) return { ...ability,
        ...(id === 'ability:hypnosis' && (entry?.settled || entry?.variant === 'quiet') ? { block: null } : {}), ru: ability.noun, fem: ability.noun, timerOnly: true,
        effectRu: ability.noun, cure: 'по окончании эффекта' };
    const custom = entry?.custom;
    if (!custom || !statusKey(custom.label) || id !== `custom:${statusKey(custom.label)}` || !effectText(custom.effect)) return null;
    const label = labelText(custom.label);
    return { noun: label, ru: label, fem: label, icon: '🔹', can: effectText(custom.effect),
        effectRu: effectText(custom.effectRu) || label, left: modelDuration(custom.turns) || 1,
        cure: 'проходит само', timerOnly: true, narrative: true };
}

const entriesOf = holder => Array.isArray(holder?.statuses) ? holder.statuses : [];
export const listOf = holder => entriesOf(holder).filter(s => Number(s?.left) > 0 && definition(s));
export const isTimed = entry => Boolean(definition(entry)?.timerOnly);
export const turnLabel = n => `${n} ${n % 100 >= 11 && n % 100 <= 14 ? 'ходов' : n % 10 === 1 ? 'ход' : n % 10 >= 2 && n % 10 <= 4 ? 'хода' : 'ходов'}`;
const effectRu = {
    stunned: 'Не может действовать или говорить связно.', paralyzed: 'Не может двигаться, действовать или говорить.',
    asleep: 'Не просыпается и не говорит, пока действует эффект.', bound: 'Может говорить, но не может уйти или свободно двигаться.',
    charmed: 'Не атакует и не действует по собственной инициативе. Речь возможна только по явной команде.',
    frightened: 'Может отступить, но не может атаковать.', blinded: 'Не видит цели. Точные действия даются хуже.',
    weakened: 'Физические действия даются хуже.', poisoned: 'Слабость и постепенная потеря сил.',
    bleeding: 'Теряет силы, пока рана не перевязана.', drunk: 'Движения и речь менее точны.', aroused: 'Труднее сосредоточиться.',
};
export const has = (holder, id) => listOf(holder).some(s => s.id === id);
/** The strongest restriction on the holder: 'act' > 'move' > 'attack' > null. */
export function blockOf(holder) {
    const b = listOf(holder).map(s => definition(s)?.block).filter(Boolean);
    return b.includes('act') ? 'act' : b.includes('move') ? 'move' : b.includes('attack') ? 'attack' : null;
}
/** Cannot strike this round (any block stops a blow). */
export const cannotStrike = (holder) => Boolean(blockOf(holder));
/** Cannot leave, surrender-and-walk, or end the scene by their own body. */
export const cannotLeave = (holder) => ['act', 'move'].includes(blockOf(holder)) || has(holder, 'charmed') || has(holder, 'ability:tether');
export function speechRule(holder) {
    if (has(holder, 'asleep') || has(holder, 'ability:dream')) return 'silent and unaware for the full remaining duration. No waking, whispered replies, or sleep-talking';
    if (has(holder, 'stunned')) return 'no coherent speech until recovered. Show involuntary reactions or silence';
    if (has(holder, 'ability:silence')) return 'no audible speech or whispering';
    if (has(holder, 'charmed')) {
        const controller = listOf(holder).find(status => status.id === 'charmed')?.by;
        return `silent by default. No spontaneous speech, explanations, questions or conversation. A short utterance is possible only if ${controller || 'the person controlling the hypnosis'} explicitly gives an in-story command to speak and the character can physically speak`;
    }
    if (has(holder, 'paralyzed') || has(holder, 'ability:paralysis')) return 'unable to move or speak for the full remaining duration';
    return '';
}
export const isOpen = (holder) => listOf(holder).some(s => definition(s)?.open);
export const modOf = (holder) => listOf(holder).reduce((a, s) => a + (definition(s)?.mod || 0), 0);
export const dotOf = (holder) => listOf(holder).reduce((a, s) => a + (definition(s)?.dot || 0), 0);

/** Adds (or refreshes) a condition. Returns the entry, or null for an unknown id. */
export function add(holder, id0, { left = null, by = '' } = {}) {
    const id = statusId(id0);
    if (!id || !holder) return null;
    holder.statuses = listOf(holder);
    const dur = Math.max(1, Math.min(MAX_STATUS_TURNS, Math.round(Number(left) || STATUSES[id].left)));
    const ex = holder.statuses.find(s => s.id === id);
    if (ex) { ex.left = Math.max(Number(ex.left), dur); ex.duration = Math.max(Number(ex.duration) || 0, ex.left); if (by) ex.by = by; return ex; }
    const entry = { id, left: dur, duration: dur, by: String(by || '').slice(0, 40) };
    holder.statuses.push(entry);
    return entry;
}
export function addAbility(holder, key, { left, by = '', variant = '', detail = '', sustained = false } = {}) {
    const id = `ability:${key}`;
    const rule = abilityDefinition(id);
    if (!holder || !rule || !modelDuration(left) || has(holder, id)) return null;
    holder.statuses = listOf(holder);
    const entry = { id, left: Math.min(left, rule.left + (sustained ? 4 : 2)), duration: Math.min(left, rule.left + (sustained ? 4 : 2)), by: effectText(by), variant, detail: effectText(detail) };
    holder.statuses.push(entry);
    return entry;
}
export function addCustom(holder, custom) {
    if (!holder || typeof custom?.id !== 'string' || !custom.id.startsWith('custom:') || !definition({ id: custom.id, custom }) || !modelDuration(custom.turns)) return null;
    holder.statuses = listOf(holder);
    if (has(holder, custom.id) || holder.statuses.filter(s => s.custom).length >= MAX_CUSTOM_PER_HOLDER) return null;
    const left = modelDuration(custom.turns);
    const entry = { id: custom.id, left, duration: left, by: '', custom: { ...custom } };
    holder.statuses.push(entry);
    return entry;
}
export function remove(holder, id0) {
    const id = statusId(id0);
    const before = listOf(holder).length;
    if (holder) holder.statuses = listOf(holder).filter(s => s.id !== id);
    return before !== listOf(holder).length;
}
/** Removes whatever holds the holder in place (breaking free, being rescued). Returns removed ids. */
export function free(holder) {
    const gone = listOf(holder).filter(s => definition(s)?.block && !isTimed(s)).map(s => s.id);
    if (gone.length) holder.statuses = listOf(holder).filter(s => !gone.includes(s.id));
    return gone;
}
/** One round / one story turn passes. Returns the ids that ran out. */
export function tick(holder, turn) {
    const ended = [];
    if (!listOf(holder).length) return ended;
    holder.statuses = listOf(holder).filter(s => {
        s.duration = Math.max(Number(s.duration) || definition(s).left, Number(s.left));
        if (typeof turn !== 'number' || s.startedAt !== turn) {
            s.left = Number(s.left) - 1;
            if (s.id === 'ability:hypnosis' && ['drop', 'back', 'answer'].includes(s.variant)) s.settled = true;
        }
        if (s.left > 0) return true;
        ended.push(s.id);
        return false;
    });
    return ended;
}

/** "💫 оглушён (2)" chips for the UI. */
export const chips = (holder, { fem = false } = {}) => listOf(holder).map(s => {
    const d = definition(s);
    return {
        id: s.id, icon: d.icon, ru: fem ? d.fem : d.ru, name: d.noun,
        left: Number(s.left), duration: Math.max(Number(s.duration) || d.left, Number(s.left)),
        effect: s.variant === 'custom' ? s.detail : effectRu[s.id] ?? d.effectRu, cure: d.cure,
    };
});
/** For prompts: "Mara is bound (5 more turns): can only talk…". */
export function describe(name, holder) {
    return listOf(holder).map(s => {
        const d = definition(s);
        if (abilityDefinition(s.id)) return `${name} has ${d.noun} for ${s.left} more turns: ${s.settled ? 'the one-off command was already carried out. Do not repeat it or invent another; the target can otherwise act freely' : d.can}${s.detail && !s.settled ? '; fixed effect: ' + JSON.stringify(s.detail) : ''}`;
        const effect = d.narrative ? `established fictional effect: ${JSON.stringify(d.can)}` : `can ${d.can}`;
        return `${name} ${d.narrative ? 'has ' + JSON.stringify(d.noun) : 'is ' + s.id.toUpperCase()}${s.by ? ` (by ${s.by})` : ''}, ${s.left} more ${s.left === 1 ? 'turn' : 'turns'}: ${effect}${isTimed(s) ? '; cannot end early' : ''}`;
    }).join('; ');
}
