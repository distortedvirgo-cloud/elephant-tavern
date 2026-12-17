import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../public/scripts/elephant/game/engine.js';
import * as ST from '../public/scripts/elephant/game/status.js';
import * as X from '../public/scripts/elephant/game/encounter.js';
import * as A from '../public/scripts/elephant/game/abilities.js';

const good = { userName: 'Алекс', rng: () => 0.99 };
const bad = { userName: 'Алекс', rng: () => 0.01 };
function make(card = 'The player is a wizard and can use magic.') {
    const s = E.ensureState(E.newState({ eroge: false, location: 'Ворота' }));
    s.npcs.mara = E.ensureNpc({ name: 'Мара', present: true });
    s.npcs.oleg = E.ensureNpc({ name: 'Олег', present: false });
    s.abilityWorld = A.worldRules(null, card);
    return s;
}
const step = (s, advanceStatuses = true) => E.applyReport(s, null, { advanceStatuses, userName: 'Алекс', reply: 'Мара ждёт.' }).state;
const learn = (s, id, mode) => A.learn(s, id, mode);
const cast = (s, id, target = 'Мара', option, opts = good) => A.cast(s, { id, target, option }, opts);

test('separate ability picks follow perk timing and require choosing a mode for shift', () => {
    const s = make();
    assert.equal(A.picks(s), 2);
    assert.equal(E.perkPicks(s), 2);
    assert.equal(learn(s, 'shift'), null);
    const next = learn(learn(s, 'shift', 'panic'), 'hypnosis');
    assert.equal(A.picks(next), 0);
    assert.equal(E.perkPicks(next), 2);
    assert.equal(learn(next, 'phantom'), null);
    next.level = 3;
    assert.equal(A.picks(next), 1);
    assert.equal(learn(next, 'shift', 'euphoria'), null);
    assert.equal(next.abilities[0].mode, 'panic');
});

test('world offers use exactly five distinct, whitelisted effects and never inherit model-supplied power', () => {
    const offers = [
        { key: 'hypnosis', name: 'Теневая власть', cost: 0, turns: 900 },
        { key: 'dream', name: 'Шёпот дрёмы' }, { key: 'dread', name: 'Ужас глубин' },
        { key: 'veil', name: 'Пыль в глазах' }, { key: 'echo', name: 'Кольцо отголосков' },
    ];
    const s = make();
    s.abilityWorld = A.worldRules({ magic: true, offers }, 'wizard world');
    const custom = A.catalog(s).filter(a => a.generated);
    assert.equal(custom.length, 5);
    assert.equal(custom[0].turns, 4);
    assert.equal(custom[0].cost, 2);
    assert.equal(A.worldRules({ magic: true, offers }, 'A world without magic').magic, false);
    assert.equal(A.worldRules({ magic: true, offers: [...offers.slice(0, 4), { key: '__proto__', name: 'Слом' }] }, '').offers.length, 0);
    assert.equal(A.catalog(make('A modern crime drama')).some(x => x.magical), false);
    assert.equal(A.catalog(make()).some(x => x.key === 'dream'), false);
});

test('rejected use is free; a resisted valid cast costs energy and locks additional casts until a real turn', () => {
    const s = learn(make(), 'paralysis');
    assert.match(cast(s, 'phantom').text, /не изучена/);
    const absent = cast(s, 'paralysis', 'Олег');
    assert.equal(absent.spent, false);
    const fail = cast(s, 'paralysis', 'Мара', '', bad);
    assert.equal(fail.spent, true);
    assert.equal(fail.ok, false);
    assert.equal(ST.listOf(fail.state.npcs.mara).length, 0);
    assert.equal(E.energyOf(fail.state), 4);
    assert.equal(fail.state.turn, s.turn);
    assert.match(cast(step(fail.state, false), 'paralysis').text, /следующий ход/);
    assert.match(cast(step(fail.state), 'paralysis').text, /сопротивляется/);
});

test('all five spells use longer fixed timers, with no free progress from the receipt, and cannot stack', () => {
    for (const [id, turns, mode] of [['hypnosis', 4, 'freeze'], ['paralysis', 3], ['shift', 5, 'panic'], ['phantom', 4, 'steps'], ['lapse', 5]]) {
        let s = learn(make(), id, mode);
        s = learn(s, id === 'paralysis' ? 'lapse' : 'paralysis');
        const res = cast(s, id, 'Мара', mode);
        assert.equal(res.ok, true, res.text);
        assert.match(res.text, /сработало/);
        let after = E.ensureState(JSON.parse(JSON.stringify(res.state)));
        assert.equal(after.turn, s.turn);
        assert.equal(ST.chips(after.npcs.mara)[0].left, turns);
        assert.match(cast(step(after), id === 'paralysis' ? 'lapse' : 'paralysis').text, /уже действует контроль/);
        after = step(after, false);
        assert.equal(ST.chips(after.npcs.mara)[0].left, turns);
        for (let count = 0; count < turns; count++) after = step(after);
        assert.equal(ST.chips(after.npcs.mara).length, 0);
        assert.equal(after.expiredStatuses[0].label, A.RULES[id].name);
    }
});

test('one-off hypnosis command is fixed and is not repeated on later replies', () => {
    const s = learn(make(), 'hypnosis');
    assert.equal(cast(s, 'hypnosis', 'Мара', 'invented command').spent, false);
    const res = cast(s, 'hypnosis', 'Мара', 'drop');
    assert.match(E.conditionsLine(res.state), /Release one object/);
    const next = step(res.state);
    assert.match(E.conditionsLine(next), /Do not repeat/);
    assert.doesNotMatch(E.conditionsLine(next), /Release one object/);
});

test('paralysis disables the model fighter as well as being visible on the NPC card', () => {
    const start = X.startEncounter(learn(make(), 'paralysis'), { variant: 'fight', title: 'Ворота', participants: [{ name: 'Мара', side: 'enemy' }], partner: 'Мара' });
    const res = cast(start, 'paralysis');
    assert.equal(res.ok, true, res.text);
    assert.equal(ST.cannotStrike(res.state.enc.participants[0]), true);
    assert.equal(ST.chips(res.state.npcs.mara)[0].left, 3);
    const next = step(res.state);
    assert.equal(ST.chips(next.npcs.mara)[0].left, 2);
    assert.equal(ST.chips(next.enc.participants[0])[0].left, 2);
});

test('prepared techniques modify and consume only the appropriate roll', () => {
    const s = cast(learn(make(), 'aim'), 'aim').state;
    const c = { skill: 'might', target: 'Мара', action_en: 'attack', dc: 8, position: 'risky' };
    assert.equal(E.rollSetup(s, c).mod, E.rollSetup(make(), c).mod + 2);
    assert.equal(E.preparedBonus(s, 'attack', 'Олег'), 0);
    assert.ok(E.resolveCheck(s, { ...c, action_en: 'lift a rock' }, { dice: [4, 4] }).state.abilityPrep);
    assert.equal(E.resolveCheck(s, c, { dice: [4, 4] }).state.abilityPrep, null);
});

test('first aid consumes a treatment and removes only bleeding, and Escape cannot remove timed paralysis', () => {
    const s = learn(make(), 'aid');
    ST.add(s, 'bleeding');
    ST.add(s, 'poisoned');
    s.harm = 2;
    E.addItem(s, { name: 'Бинт', qty: 1, effect: 'heal' });
    const res = cast(s, 'aid', 'self');
    assert.equal(res.ok, true, res.text);
    assert.equal(res.state.harm, 2);
    assert.equal(ST.has(res.state, 'poisoned'), true);
    assert.equal(ST.has(res.state, 'bleeding'), false);
    assert.equal(res.state.items.includes('Бинт'), false);
    const escape = learn(make(), 'escape');
    ST.add(escape, 'bound');
    ST.add(escape, 'paralyzed');
    assert.equal(cast(escape, 'escape').spent, false);
});

test('manual receipt writes exactly one character-labelled line and saves, without asking the narrator', async () => {
    const res = cast(learn(make(), 'paralysis'), 'paralysis');
    let added = 0, saved = 0;
    const ctx = { chat: [], chatMetadata: {}, name2: 'Летописец',
        addOneMessage(m, o) { added++; assert.equal(this.chat[0], m); assert.equal(o.showSwipes, false); },
        async saveChat() { saved++; },
        generate() { assert.fail('ability must not request the narrator'); },
    };
    const m = await A.appendReceipt(ctx, res);
    assert.equal(ctx.chat.length, 1);
    assert.deepEqual([added, saved], [1, 1]);
    assert.equal(m.name, 'Летописец');
    assert.equal(m.is_system, true);
    assert.equal(m.extra.elephant_game.state.storySteps, res.state.storySteps);
    assert.match(m.mes, /^Паралич → Мара: сработало \(3 хода\)\.$/);
    assert.deepEqual(A.parseCast('Гипноз ; Мара ; Замри'), { id: 'Гипноз', target: 'Мара', option: 'freeze' });
    assert.equal(A.apparentCast('Я гипнотизирую стражника.'), true);
    assert.equal(A.apparentCast('I cast a glance at her.'), false);
});

test('quick menu preselects only a single target or an encounter selection', () => {
    const s = make();
    const ability = key => A.choices(s).find(x => x.key === key);
    assert.equal(A.targetChoices(s, ability('aim')).selected, 'Мара');
    s.npcs.oleg.present = true;
    assert.equal(A.targetChoices(s, ability('aim')).selected, '');
    const duel = X.startEncounter(s, { kind: 'combat', partner: 'Олег' });
    assert.equal(A.targetChoices(duel, ability('aim')).selected, 'Олег');
    assert.equal(A.targetChoices(s, ability('guard')).rows.length, 0);
    ST.add(s, 'bleeding');
    assert.equal(A.targetChoices(s, ability('aid')).selected, 'self');
    ST.add(s.npcs.mara, 'bleeding');
    assert.equal(A.targetChoices(s, ability('aid')).selected, '');
});

test('one visible choice per effect, preserving learned names and aliases', () => {
    const s = learn(make(), 'guard');
    s.abilityWorld = A.worldRules({ magic: false, offers: ['guard', 'aim', 'escape', 'aid', 'distract']
        .map((key, i) => ({ key, name: 'Приём ' + i })) }, '');
    const list = A.choices(s);
    assert.equal(list.length, 5);
    assert.equal(list.find(x => x.key === 'guard').id, 'guard');
    const next = learn(s, 'world-2');
    assert.equal(A.learned(next, 'Точный удар').id, 'world-2');
    assert.equal(A.learned(next, 'Приём 1').id, 'world-2');
    assert.equal(A.learned(next, 'aim').id, 'world-2');
    assert.equal(A.learned(next, 'escape'), null);
});
