/** Learned actions. The helper supplies names, never rule text, numbers, or new mechanics. */
import * as E from './engine.js';
import * as ST from './status.js';

const rule = (name, description, turns, options = null) => ({ name, description, turns, options, magical: true, cost: 2 });
const hypnosis = {
    freeze: ['Замри', 'Stay where you are and do not sound the alarm'],
    back: ['Отойди', 'Move a few steps away from the caster or the nearby obstacle'],
    drop: ['Выпусти предмет', 'Release one object already held in your hands'],
    quiet: ['Не поднимай тревогу', 'Do not call out or raise an alarm'],
};
const shifts = {
    daze: ['Ступор', 'hard to concentrate; respond slowly, without changing goals or loyalties'],
    panic: ['Паника', 'misread a plausible harmless stimulus as a threat; react defensively by choice'],
    euphoria: ['Эйфория', 'unusually carefree and less watchful, but still free to choose'],
};
const phantoms = {
    steps: ['Чужие шаги', 'hear footsteps from nearby even though nobody is there'],
    shadow: ['Тень в дверях', 'see a fleeting silhouette nearby; it has no physical effect'],
    alarm: ['Ложная тревога', 'hear a short false alarm that nobody else can hear'],
};
export const RULES = Object.freeze({
    hypnosis: rule('Гипноз', 'Одна команда, без подмены воли или отношений. Цель может отреагировать после пробуждения.', 4, hypnosis),
    paralysis: rule('Паралич', 'Цель в сознании, но не может двигаться, говорить или физически действовать.', 3),
    shift: rule('Сдвиг сознания', 'Ступор, паника или эйфория. Цель остаётся свободна в выборе действий.', 5, shifts),
    phantom: rule('Фантом', 'Одна частная иллюзия без физического эффекта.', 4, phantoms),
    lapse: rule('Провал памяти', 'Затуманивает последнее замеченное событие. Новые улики и старые воспоминания остаются.', 5),
    dream: { ...rule('Навеянный сон', 'Цель засыпает на три хода и не может действовать.', 3), offerOnly: true },
    dread: { ...rule('Волна ужаса', 'Страх мешает цели атаковать, но она может бежать или защищаться.', 4), offerOnly: true },
    tether: { ...rule('Ментальный якорь', 'Цель не может покинуть текущую зону, но может разговаривать и действовать на месте.', 4), offerOnly: true },
    veil: { ...rule('Пелена', 'Цель не видит мелких деталей и хуже выполняет точные действия.', 4), offerOnly: true },
    echo: { ...rule('Зацикленный звук', 'Один недавний звук кажется цели повторяющимся, но не скрывает новые события.', 4), offerOnly: true },
    aim: { name: 'Точный удар', description: '+2 к следующей атаке по выбранной цели. Не добавляет урона.', turns: 2, cost: 1, check: 'attack', target: true },
    guard: { name: 'Защитная стойка', description: '+2 к следующей проверке защиты.', turns: 2, cost: 1, check: 'defend' },
    escape: { name: 'Уход из захвата', description: 'Проверка ловкости с +2: при успехе снимает обычные путы.', turns: 0, cost: 1 },
    aid: { name: 'Первая помощь', description: 'На себя или персонажа рядом. С расходным лечебным предметом проверка знания с +2 останавливает кровотечение, но не лечит рану.', turns: 0, cost: 1, target: true },
    distract: { name: 'Отвлечение', description: 'После проверки обаяния +2 к следующей попытке незаметно пройти мимо цели.', turns: 3, cost: 1, check: 'sneak', target: true },
});

const normalize = value => String(value ?? '').normalize('NFKC').trim().toLowerCase().replace(/ё/gu, 'е');
const label = value => typeof value === 'string' ? value.normalize('NFKC').replace(/[^\p{L}\p{N} -]/gu, ' ').replace(/\s+/gu, ' ').trim().slice(0, 40).trim() : '';
export const picks = s => Math.max(0, E.START_PERKS + Math.floor((s.level || 1) / E.PERK_EVERY) - (s.abilities?.length ?? 0));
const ruleOf = id => Object.hasOwn(RULES, id) ? RULES[id] : null;
export function catalog(s) {
    const magic = s.abilityWorld?.magic === true;
    const base = Object.keys(RULES).filter(id => !RULES[id].offerOnly && (magic || !RULES[id].magical)).map(id => ({ id, key: id, ...RULES[id] }));
    const extras = (s.abilityWorld?.offers ?? []).flatMap(o => {
        const r = ruleOf(o?.key);
        return r && (!r.magical || magic) && /^world-[1-5]$/u.test(o.id) && label(o.name)
            ? [{ ...r, id: o.id, key: o.key, name: label(o.name), generated: true }] : [];
    });
    return [...base, ...extras];
}

/** No magic by default. Don't override an explicit mundane card or inability. */
export function worldRules(raw, card) {
    const text = String(card ?? '');
    const denies = /(?:\b(?:no|without) (?:any )?magic\b|\b(?:cannot|can.t) (?:use magic|cast spells)|магии нет|без магии|(?:не умеет|не может) (?:колдовать|применять магию))/iu.test(text);
    const supports = /(?:\b(?:magic|witch|wizard|sorcery|spellcaster)\b|магия|магический|заклинан|колдун|чароде)/iu.test(text);
    const magic = !denies && (raw?.magic === true || (!raw && supports));
    const offers = [];
    const names = new Set(Object.values(RULES).map(r => normalize(r.name)));
    const offeredKeys = new Set();
    for (const o of Array.isArray(raw?.offers) ? raw.offers.slice(0, 20) : []) {
        const r = ruleOf(o?.key);
        const name = label(o?.name);
        if (!r || (r.magical && !magic) || !name || names.has(normalize(name)) || offeredKeys.has(o.key)) continue;
        names.add(normalize(name));
        offeredKeys.add(o.key);
        offers.push({ id: `world-${offers.length + 1}`, key: o.key, name });
        if (offers.length === 5) break;
    }
    return { magic, offers: offers.length === 5 ? offers : [] };
}

export function learn(s, id, mode = '') {
    const next = E.ensureState(E.clone(s));
    const a = catalog(next).find(x => x.id === id);
    if (!a || !picks(next) || next.abilities.some(x => x.key === a.key)) return null;
    if (a.key === 'shift') {
        if (!Object.hasOwn(shifts, mode) || next.abilities.some(x => x.key === a.key && x.mode === mode)) return null;
    }
    next.abilities.push({ id, key: a.key, mode: a.key === 'shift' ? mode : '' });
    return next;
}
export function targets(state) {
    const participants = (state.enc?.status === 'active' ? state.enc.participants || [] : []);
    const found = [...participants.filter(p => p.bar > 0).map(holder => ({ holder, npc: E.resolveNpc(state, holder.name) })),
        ...Object.values(state.npcs || {}).filter(n => n.present && !participants.some(p => E.resolveNpc(state, p.name) === n || normalize(p.name) === normalize(n.name))).map(npc => ({ holder: npc, npc }))];
    return found.filter(({ holder }) => normalize(holder.name)).map(x => ({ ...x, name: x.holder.name }));
}
const controls = h => ST.listOf(h).some(e => e.id.startsWith('ability:') || ['charmed', 'paralyzed', 'asleep', 'stunned'].includes(e.id));
const turnKey = s => Number(s.storySteps) || 0;
const result = (state, text, { ok = false, spent = false, name = '' } = {}) => ({ state, text, ok, spent, name });

export function cast(state, { id, target, option } = {}, { rng = Math.random, userName = '' } = {}) {
    const s = E.ensureState(E.clone(state));
    const a = catalog(s).find(x => x.id === id || normalize(x.name) === normalize(id));
    const owned = a && s.abilities.find(x => x.id === a.id && x.key === a.key);
    const fail = why => result(state, why);
    if (!owned) return fail('Способность не изучена.');
    if (s.abilityUsedAt === turnKey(s)) return fail('Способность уже использована. Сделай следующий ход.');
    if (ST.blockOf(s) === 'act') return fail('Герой сейчас не может применить способность.');
    if (E.energyOf(s) < a.cost) return fail('Недостаточно сил.');
    const self = a.key === 'aid' && (normalize(target) === 'себя' || normalize(target) === 'self');
    const matches = targets(s).filter(x => normalize(x.name) === normalize(target));
    const t = self ? { holder: s, npc: null, name: 'Герой' } : matches.length === 1 ? matches[0] : null;
    if ((a.magical || a.target) && !t) return fail('Выбери персонажа, который сейчас в сцене.');
    if (a.magical && controls(t.holder)) return fail('На цели уже действует контроль.');
    const mode = a.key === 'shift' ? owned.mode : option;
    if (a.options && !Object.hasOwn(a.options, mode)) return fail('Выбери вариант эффекта.');
    if (a.key === 'escape' && !ST.has(s, 'bound')) return fail('Героя сейчас ничто не удерживает.');
    let treatment;
    if (a.key === 'aid') {
        if (!ST.has(t.holder, 'bleeding')) return fail('У цели нет кровотечения.');
        treatment = Object.entries(s.gear).find(([, g]) => g.consumable && g.effect === 'heal' && g.qty > 0);
        if (!treatment) return fail('Нужен расходный лечебный предмет.');
    }
    const labelName = t && !self ? ` → ${t.name}` : '';
    const resistanceKey = t && normalize(t.npc?.name || t.name);
    // Keep resistance briefly across turning the encounter UI off and on.
    if (a.magical && s.abilityResistance.some(x => x.name === resistanceKey && x.until > turnKey(s))) return fail('Цель ещё сопротивляется магии разума.');
    s.abilityUsedAt = turnKey(s);
    E.strain(s, a.cost, null);
    if (a.magical) s.abilityResistance = [...s.abilityResistance.filter(x => x.until > turnKey(s)), { name: resistanceKey, until: turnKey(s) + 2 }].slice(-30);
    if (treatment) E.useItem(s, treatment[0], 1);
    if (a.magical || ['escape', 'aid', 'distract'].includes(a.key)) {
        const skill = a.magical || a.key === 'aid' ? 'lore' : a.key === 'escape' ? 'finesse' : 'charm';
        const power = Number(t?.npc?.skills?.resolve ?? t?.npc?.resolve ?? t?.holder?.power ?? 2);
        const dc = Math.min(15, Math.max(6, (a.magical ? 7 + (Number.isFinite(power) ? power : 2) : 8) + (E.DIFFICULTY[s.difficulty]?.dc ?? 0)));
        const bonus = ['escape', 'aid'].includes(a.key) ? 2 : 0;
        const dice = E.rollDice(rng, E.hasAdvantage(state, skill) ? 3 : 2).sort((a, b) => b - a).slice(0, 2);
        if ((dice[0] === 1 && dice[1] === 1) || (dice[0] + dice[1] + E.modifier(state, skill) + bonus < dc)) {
            return result(s, `${a.name}${labelName}: ${a.magical ? 'цель сопротивилась' : 'не удалось'}.`, { spent: true, name: a.name });
        }
    }
    if (a.magical) {
        const entry = ST.addAbility(t.holder, a.key, { left: a.turns, by: userName, variant: mode, detail: a.options?.[mode]?.[1] });
        if (!entry) return fail('Эффект не может быть наложен.');
        if (t.npc && t.npc !== t.holder) t.npc.statuses = ST.listOf(t.holder).map(x => E.clone(x));
    } else if (a.key === 'escape') {
        ST.remove(s, 'bound');
    } else if (a.key === 'aid') {
        ST.remove(t.holder, 'bleeding');
        if (t.npc && t.npc !== t.holder) ST.remove(t.npc, 'bleeding');
    } else if (a.check) {
        s.abilityPrep = { kind: a.check, target: t?.name || '', until: turnKey(s) + a.turns };
    }
    const text = `${a.name}${labelName}: сработало${a.turns ? ` (${ST.turnLabel(a.turns)})` : ''}.`;
    s.journal = [...(s.journal || []), { turn: s.turn, time: s.time, text, tone: 'info' }].slice(-80);
    return result(s, text, { ok: true, spent: true, name: a.name });
}

// Catch obvious attempts without intercepting mere references or out-of-character questions.
// The narrator also receives a hard capability rule for paraphrases.
export const apparentCast = text => /(?:^|[\s*])(?:применяю\s+(?:способность|гипноз|паралич|заклинание)|кастую|гипнотизирую|загипнотизирую|парализую|стираю\s+(?:ему|ей|им)?\s*память|накладываю\s+(?:паралич|чары|заклинание)|i\s+(?:cast\s+(?!a\s+glance)\S+|hypnotize|hypnotise|paralyze|paralyse))(?![\p{L}\p{N}_])/iu.test(text);

/** A local character receipt, not a narrated exchange. Hidden from prompt history. */
export function receipt(result, { name, date }) {
    return { name: name || 'Игра', is_user: false, is_system: true, send_date: date, mes: result.text,
        extra: { elephantAbilityReceipt: true, elephant_game: { state: result.state } } };
}

export async function appendReceipt(c, outcome) {
    const message = receipt(outcome, { name: c.name2, date: new Date().toISOString() });
    c.chat.push(message);
    c.chatMetadata.tainted = true;
    c.addOneMessage(message, { showSwipes: false });
    await c.saveChat();
    return message;
}

export function parseCast(text) {
    const [id, target, value] = String(text || '').split(/[;|]/u, 3).map(x => x.trim());
    const rule = Object.entries(RULES).find(([key, r]) => normalize(key) === normalize(id) || normalize(r.name) === normalize(id));
    const option = rule && Object.entries(rule[1].options || {}).find(([k, [title]]) => normalize(k) === normalize(value) || normalize(title) === normalize(value));
    return { id, target, option: option?.[0] ?? value };
}
