/** Learned actions. The helper supplies names, never rule text, numbers, or new mechanics. */
import * as E from './engine.js';
import * as ST from './status.js';

const rule = (name, description, turns, options = null) => ({ name, description, turns, options, magical: true, cost: 2 });
const hypnosis = {
    follow: ['Следуй за мной', 'Follow the caster while physically able'],
    answer: ['Ответь на вопрос', 'Answer the next question truthfully from your own knowledge; admit ignorance when necessary'],
    hide: ['Не замечай меня', 'Overlook the caster unless directly touched or attacked'],
    guide: ['Покажи дорогу', 'Lead the caster to the requested place only if you know the way'],
    custom: ['Своя команда', ''],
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
    hypnosis: rule('Гипноз', 'Выбери приказ или напиши свой. Длительные команды действуют до конца таймера.', 4, hypnosis),
    paralysis: rule('Паралич', 'Цель в сознании, но не может двигаться, говорить или физически действовать.', 3),
    shift: rule('Сдвиг сознания', 'Ступор, паника или эйфория. Цель остаётся свободна в выборе действий.', 5, shifts),
    phantom: rule('Фантом', 'Одна частная иллюзия без физического эффекта.', 4, phantoms),
    lapse: rule('Провал памяти', 'Затуманивает последнее замеченное событие. Новые улики и старые воспоминания остаются.', 5),
    dream: rule('Навеянный сон', 'Цель засыпает и не может действовать.', 3),
    dread: rule('Волна ужаса', 'Страх мешает цели атаковать, но она может бежать или защищаться.', 4),
    tether: rule('Ментальный якорь', 'Цель не может покинуть текущую зону, но может разговаривать и действовать на месте.', 4),
    veil: rule('Пелена', 'Цель не видит мелких деталей и хуже выполняет точные действия.', 4),
    echo: rule('Зацикленный звук', 'Один недавний звук кажется цели повторяющимся, но не скрывает новые события.', 4),
    whisper: rule('Мыслеречь', 'Обмен мыслями наедине. Окружающие не слышат беседу.', 5),
    empathy: rule('Эмпатия', 'Чувствуешь сильнейшую эмоцию цели, но не причину.', 4),
    mirror: rule('Зеркало', 'Цель невольно повторяет твои жесты и мимику.', 3),
    tongues: rule('Общий язык', 'Вы понимаете речь друг друга, сохраняя свои языки.', 6),
    silence: rule('Печать тишины', 'Цель может общаться только без звука.', 3),
    truth: rule('Печать правды', 'Цель не способна солгать, но может промолчать.', 4),
});

const normalize = value => String(value ?? '').normalize('NFKC').trim().toLowerCase().replace(/ё/gu, 'е');
const label = value => typeof value === 'string' ? value.normalize('NFKC').replace(/[^\p{L}\p{N} -]/gu, ' ').replace(/\s+/gu, ' ').trim().slice(0, 40).trim() : '';
export const picks = s => Math.max(0, E.START_PERKS + Math.floor((s.level || 1) / E.PERK_EVERY) - (s.abilities?.length ?? 0));
const ruleOf = id => Object.hasOwn(RULES, id) ? RULES[id] : null;
export function catalog(s) {
    const base = Object.keys(RULES).map(id => ({ id, key: id, ...RULES[id] }));
    const extras = (s.abilityWorld?.offers ?? []).flatMap(o => {
        const r = ruleOf(o?.key);
        return r && /^world-[1-5]$/u.test(o.id) && label(o.name)
            ? [{ ...r, id: o.id, key: o.key, name: label(o.name), generated: true }] : [];
    });
    return [...base, ...extras].map(a => {
        const xp = Math.max(0, Math.floor(Number(s.abilities?.find(x => x.key === a.key)?.xp) || 0));
        const rank = xp >= 10 ? 3 : xp >= 5 ? 2 : 1;
        const own = s.abilities?.find(x => x.id === a.id && x.key === a.key);
        const accent = accents.includes(own?.accent) && own.accent !== a.key ? own.accent : '';
        const style = accent ? { name:label(own.title) || a.name, accent, description:a.description + ' Также на 2 хода: ' + RULES[accent].description } : {};
        return { ...a, ...style, xp, rank, turns: a.turns + rank - 1, cost: (rank === 3 ? 1 : a.cost) + Number(Boolean(accent)) };
    });
}

/** The learned version wins, then the world's version. Commands still accept template names. */
export function choices(state) {
    const list = catalog(state);
    const selected = new Map(list.map(a => [a.key, a]));
    for (const owned of state.abilities || []) {
        const a = list.find(x => x.key === owned.key && x.id === owned.id);
        if (a) selected.set(a.key, a);
    }
    return [...selected.values()];
}

export function learned(state, id) {
    const query = normalize(id);
    if (!query) return null;
    const known = choices(state).filter(a => state.abilities.some(x => x.id === a.id && x.key === a.key));
    return known.find(a => normalize(a.id) === query || normalize(a.name) === query)
        ?? known.find(a => a.key === query || normalize(RULES[a.key].name) === query) ?? null;
}

// Magic belongs to the player. The helper can only rename known spells.
export function worldRules(raw) {
    const magic = true;
    const offers = [];
    const names = new Set([...Object.keys(RULES), ...Object.values(RULES).map(r => normalize(r.name))]);
    const offeredKeys = new Set();
    for (const o of Array.isArray(raw?.offers) ? raw.offers.slice(0, 20) : []) {
        const r = ruleOf(o?.key);
        const name = label(o?.name);
        if (!r || !name || names.has(normalize(name)) || offeredKeys.has(o.key)) continue;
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
const turnKey = s => Number(s.storySteps) || 0;
const result = (state, text, { ok = false, spent = false, name = '' } = {}) => ({ state, text, ok, spent, name });

// The preview uses exactly the same validation, resources and target as the final roll.
function planCast(state, { id, target, option, technique, tune, command: rawCommand } = {}) {
    const s = E.ensureState(E.clone(state));
    const a = learned(s, id);
    const owned = a && s.abilities.find(x => x.id === a.id && x.key === a.key);
    const fail = why => result(state, why);
    if (!owned) return fail('Способность не изучена.');
    if (s.abilityUsedAt === turnKey(s) && (!s.castKeys || s.castKeys.includes(a.key))) return fail('Это заклинание уже использовано. Сделай следующий ход.');
    if (ST.blockOf(s) === 'act') return fail('Герой сейчас не может применить способность.');
    const precision = technique === 'precise' && a.rank >= 2;
    const rapid = technique === 'rapid' && a.rank >= 3;
    if (precision) a.cost++;
    if (tune === 'power' || tune === 'sustain') a.cost += 2;
    if (tune === 'sustain') a.turns += 2;
    if (rapid) a.turns -= 2;
    if (E.energyOf(s) < a.cost) return fail('Недостаточно сил.');
    const matches = targets(s).filter(x => normalize(x.name) === normalize(target));
    if (matches.length !== 1) return fail('Выбери персонажа, который сейчас в сцене.');
    const t = matches[0];
    if (ST.has(t.holder, 'ability:' + a.key)) return fail('Это заклинание уже действует.');
    const mode = a.key === 'shift' ? owned.mode : Object.keys(a.options || {}).find(k =>
        normalize(k) === normalize(option) || normalize(a.options[k][0]) === normalize(option));
    if (a.options && !Object.hasOwn(a.options, mode)) return fail('Выбери вариант эффекта.');
    const command = mode === 'custom' ? String(rawCommand || '').trim() : '';
    if (mode === 'custom' && (!command || command.length > 160 || /[<>]/.test(command))) return fail('Введи команду до 160 символов без разметки.');
    const labelName = ' → ' + t.name;
    const resistanceKey = normalize(t.npc?.name || t.name);
    if (s.abilityResistance.some(x => x.name === resistanceKey && x.key === a.key && x.until > turnKey(s))) return fail('Цель ещё сопротивляется этому заклинанию.');
    const combo = combination(t.holder, a.key);
    if (a.accent && ST.has(t.holder,'ability:' + a.accent)) return fail('Дополнительные чары уже действуют.');
    const power = Number(t.npc?.skills?.resolve ?? t.npc?.resolve ?? t.holder.power ?? 2);
    const dc = Math.min(15, Math.max(6, 7 + (Number.isFinite(power) ? power : 2) + (E.DIFFICULTY[s.difficulty]?.dc ?? 0)));
    const check = { skill: 'lore', dc, mod: E.modifier(state, 'lore') + a.rank - 1 + Number(Boolean(combo)) + (precision ? 2 : rapid ? 1 : 0) + (tune === 'power' ? 2 : 0), adv: E.hasAdvantage(state, 'lore') };
    return { s, a, t, mode, labelName, command, resistanceKey, check, combo };
}

// Ability checks are binary. Double ones always fail, even with a large modifier.
function passes({ dc, mod }, [x, y]) {
    return x + y > 2 && x + y + mod >= dc;
}

export function preview(state, input) {
    const { a, check, text, combo } = planCast(state, input);
    if (!a) return { available: false, text };
    let wins = 0;
    for (let x = 1; x <= 6; x++) for (let y = 1; y <= 6; y++) {
        if (check.adv) {
            for (let z = 1; z <= 6; z++) wins += Number(passes(check, E.bestTwo([x, y, z])));
        } else wins += Number(passes(check, [x, y]));
    }
    const percent = Math.round(100 * wins / (check.adv ? 216 : 36));
    return { available: true, percent, text: E.SKILLS[check.skill].ru + ' · сложность ' + check.dc + ' · ' + percent + '% · ⚡ ' + a.cost + ' · ' + ST.turnLabel(a.turns) + (combo ? ' · ' + combo + ' +1' : '') };
}

export function cast(state, input, { rng = Math.random, userName = '' } = {}) {
    const plan = planCast(state, input);
    const { s, a, t, mode, labelName, command, resistanceKey, check } = plan;
    if (!a) return plan;
    s.castKeys = [...(s.abilityUsedAt === turnKey(s) ? s.castKeys : []), a.key];
    s.abilityUsedAt = turnKey(s);
    E.strain(s, a.cost, null);
    let detail = '−' + a.cost + ' ⚡';
    const finish = (ok, message) => {
        const text = a.name + labelName + ': ' + message + '.';
        s.journal = [...(s.journal || []), { turn: s.turn, time: s.time, text, sub: detail, tone: ok ? 'info' : 'bad' }].slice(-80);
        return result(s, text, { ok, spent: true, name: a.name });
    };
    if (check) {
        const dice = E.rollDice(rng, check.adv ? 3 : 2);
        const best = E.bestTwo(dice);
        const ok = passes(check, best);
        const total = best[0] + best[1] + check.mod;
        s.log = [{ ...check, dice, total, label_ru: a.name + labelName, outcome: ok ? 'success' : 'fail' }, ...s.log].slice(0, 30);
        detail = '🎲 ' + best.join(' + ') + (check.mod < 0 ? ' − ' : ' + ') + Math.abs(check.mod)
            + ' = ' + total + ' / ' + check.dc + ' · ' + detail;
        if (!ok) {
            s.abilityResistance = [...s.abilityResistance.filter(x => x.until > turnKey(s)), { name: resistanceKey, key: a.key, until: turnKey(s) + 2 }].slice(-30);
            return finish(false, 'цель сопротивилась');
        }
    }
    const entry = ST.addAbility(t.holder, a.key, { left: a.turns, sustained: input.tune === 'sustain', by: userName, variant: mode, detail: command || a.options?.[mode]?.[1] });
    if (!entry) return result(state, 'Эффект не может быть наложен.');
    if (a.accent) ST.addAbility(t.holder, a.accent, { left:2, by:userName });
    if (plan.combo) detail += ' · ' + plan.combo + ' +1';
    s.spellHistory = [...magicContext(s), { name:a.name, target:t.name, step:turnKey(s) }].slice(-6);
    if (t.npc && t.npc !== t.holder) t.npc.statuses = ST.listOf(t.holder).map(x => E.clone(x));
    s.abilities.find(x => x.key === a.key).xp = a.xp + 1;
    detail += ' · +1 к мастерству';
    if ([5, 10].includes(a.xp + 1)) detail += ' · ранг ' + (a.rank + 1);
    return finish(true, (plan.combo ? plan.combo + ' · ' : '') + 'сработало' + (a.turns ? ' (' + ST.turnLabel(a.turns) + ')' : ''));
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
    const [id, target, ...parts] = String(text || '').split(/[;|]/u).map(x => x.trim());
    const value = parts.join('; ');
    const rule = Object.entries(RULES).find(([key, r]) => normalize(key) === normalize(id) || normalize(r.name) === normalize(id));
    const option = rule && Object.entries(rule[1].options || {}).find(([k, [title]]) => normalize(k) === normalize(value) || normalize(title) === normalize(value));
    if (rule?.[0] === 'hypnosis' && value && !option) return { id, target, option: 'custom', command: value };
    return { id, target, option: option?.[0] ?? value };
}

/** Preselect only an unambiguous target or the explicitly selected combat target. */
export function targetChoices(state, ability) {
    const rows = targets(state).map(x => ({ value: x.name, label: x.name, holder: x.holder }));
    const selected = rows.length === 1 ? rows[0] : rows.find(x => x.value === state.enc?.target);
    return { rows, selected: selected?.value || '' };
}

export const accents = ['echo','empathy','veil','tongues','whisper','mirror'];
const pairs = [
    ['whisper','empathy','Сопереживание'], ['dream','silence','Тихий сон'],
    ['phantom','echo','Живая иллюзия'], ['truth','tongues','Честный перевод'],
    ['veil','mirror','Зеркальный туман'], ['dread','tether','Круг страха'],
    ['hypnosis','whisper','Внутренний голос'], ['lapse','shift','Затмение'],
];
export function partner(key) {
    const pair = pairs.find(([a,b]) => a === key || b === key);
    return pair && RULES[pair[0] === key ? pair[1] : pair[0]].name;
}
export function combination(holder, key) {
    return pairs.find(([a,b]) => (a === key && ST.has(holder,'ability:' + b)) || (b === key && ST.has(holder,'ability:' + a)))?.[2];
}
export function design(state, draft) {
    const name = label(draft?.name);
    const key = draft?.key;
    const accent = draft?.accent;
    if (!name || !ruleOf(key) || !accents.includes(accent) || key === accent || !picks(state)) return null;
    if (catalog(state).some(a => normalize(a.name) === normalize(name) || normalize(a.id) === normalize(name))) return null;
    const next = learn(state, key, draft.mode);
    if (!next) return null;
    Object.assign(next.abilities.at(-1), { title:name, accent });
    return next;
}
export function magicContext(state) {
    return (state.spellHistory || []).filter(x => state.storySteps - x.step < 2);
}
export function witnessMagic(s, reports, reply) {
    if (!Array.isArray(reports)) return;
    for (const w of reports.slice(0,3)) {
        const npc = typeof w?.name === 'string' && E.resolveNpc(s,w.name);
        const spell = magicContext(s).find(x => x.target === w?.target && x.name === w?.spell);
        if (!spell || !npc?.present || ST.blockOf(npc) === 'act' || typeof w.quote !== 'string' || w.quote.length > 180 || !w.quote.includes(npc.name)
            || !w.quote.includes(spell.name) || !reply.includes(w.quote)) continue;
        npc.magicMemory = { quote:w.quote, step:s.storySteps };
    }
}
