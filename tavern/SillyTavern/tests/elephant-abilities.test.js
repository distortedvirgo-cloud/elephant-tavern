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
    assert.equal(A.worldRules({ magic: true, offers }, 'A world without magic').magic, true);
    assert.equal(A.worldRules({ magic: true, offers: [...offers.slice(0, 4), { key: '__proto__', name: 'Слом' }] }, '').offers.length, 0);
    assert.equal(A.catalog(make('A modern crime drama')).every(x => x.magical), true);
    assert.equal(A.catalog(make()).some(x => x.key === 'dream'), true);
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

test('all five spells use longer fixed timers, with no free progress from the receipt, and support independent overlapping timers', () => {
    for (const [id, turns, mode] of [['hypnosis', 4, 'freeze'], ['paralysis', 3], ['shift', 5, 'panic'], ['phantom', 4, 'steps'], ['lapse', 5]]) {
        let s = learn(make(), id, mode);
        s = learn(s, id === 'paralysis' ? 'lapse' : 'paralysis');
        const res = cast(s, id, 'Мара', mode);
        assert.equal(res.ok, true, res.text);
        assert.match(res.text, /сработало/);
        let after = E.ensureState(JSON.parse(JSON.stringify(res.state)));
        assert.equal(after.turn, s.turn);
        assert.equal(ST.chips(after.npcs.mara)[0].left, turns);
        const combo = cast(after, id === 'paralysis' ? 'lapse' : 'paralysis');
        assert.equal(combo.ok, true);
        assert.equal(ST.listOf(combo.state.npcs.mara).length, 2);
        assert.equal(cast(step(combo.state), id, 'Мара', mode).spent, false);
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

test('physical skills refund their slots and saved spells keep progress', () => {
    const s = make();
    s.abilities = [{ id: 'guard', key: 'guard' }, { id: 'world-3', key: 'truth', xp: 7 }];
    E.ensureState(s);
    assert.equal(A.picks(s), 1);
    assert.equal(A.learned(s, 'truth').rank, 2);
    assert.equal(A.learn(s, 'guard'), null);
});

test('each spell levels independently after successful casts', () => {
    let s = learn(learn(make(), 'truth'), 'mirror');
    for (let i = 0; i < 10; i++) {
        const res = cast(s, 'truth');
        assert.ok(res.ok);
        s = res.state;
        s.stress = 0;
        for (let j = 0; j < 6; j++) s = step(s);
    }
    assert.equal(A.learned(s, 'mirror').rank, 1);
    assert.equal(A.learned(s, 'truth').cost, 1);
    assert.equal(ST.listOf(cast(s, 'truth').state.npcs.mara)[0].left, 6);
});

test('custom command survives serialization and silence remains active', () => {
    const s = learn(learn(make(), 'hypnosis'), 'silence');
    const order = A.parseCast('Гипноз ; Мара ; Иди к окну');
    const res = A.cast(s, order, good);
    assert.ok(res.ok);
    const next = cast(JSON.parse(JSON.stringify(res.state)), 'silence');
    assert.match(E.conditionsLine(next.state), /Иди к окну/);
    assert.match(ST.speechRule(next.state.npcs.mara), /no audible/);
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
    assert.equal(A.targetChoices(s, ability('truth')).selected, 'Мара');
    s.npcs.oleg.present = true;
    assert.equal(A.targetChoices(s, ability('truth')).selected, '');
    const duel = X.startEncounter(s, { kind: 'combat', partner: 'Олег' });
    assert.equal(A.targetChoices(duel, ability('truth')).selected, 'Олег');
});

test('a renamed spell is available by either name', () => {
    const s = make();
    s.abilityWorld = A.worldRules({ offers: ['truth', 'mirror', 'shift', 'echo', 'dream'].map((key, i) => ({ key, name: 'Чары ' + i })) });
    const next = learn(s, 'world-1');
    assert.equal(A.learned(next, 'Печать правды').id, 'world-1');
    assert.equal(A.learned(next, 'Чары 0').key, 'truth');
    assert.equal(A.choices(next).filter(a => a.key === 'truth').length, 1);
});

test('the tracker no longer loses the seventh contact', () => {
    const npcs = Array.from({ length: 10 }, (_, i) => ({ name: 'Стражник ' + i, present: true }));
    const { state } = E.applyReport(make(), { npcs });
    assert.ok(E.resolveNpc(state, 'Стражник 9')?.present);
});

test('all available spells have working status definitions and independent timers', () => {
    for (const a of A.choices(make())) {
        const mode = Object.keys(a.options || {})[0];
        const s = learn(make(), a.id, mode);
        const res = cast(s, a.id, 'Мара', mode);
        assert.ok(res.ok, a.id);
        assert.equal(ST.chips(res.state.npcs.mara)[0].left, a.turns);
    }
});

test('crafted two-school spells persist and preview matches both resource and effects', () => {
    const s = A.design(make(),{name:'Лунное эхо',key:'silence',accent:'echo'});
    const input = {id:'Лунное эхо',target:'Мара'};
    assert.equal(A.learned(s,input.id).cost,3);
    const res = A.cast(s,input,good);
    assert.equal(res.ok,true);
    assert.equal(E.energyOf(s)-E.energyOf(res.state),3);
    assert.ok(ST.has(res.state.npcs.mara,'ability:echo'));
    assert.ok(ST.has(res.state.npcs.mara,'ability:silence'));
    assert.equal(A.design(make(),{name:'Чары',key:'dream',accent:'dream'}),null);
    assert.equal(A.design(make(),{name:'Чары',key:'dream',accent:'fake'}),null);
    const fail = A.cast(s,input,bad);
    assert.equal(fail.ok,false);
    assert.ok(!ST.has(fail.state.npcs.mara,'ability:echo'));
});

test('resonance is target-specific and learned technique costs are enforced', () => {
    let s = learn(learn(make(),'whisper'),'empathy');
    s.abilities[1].xp = 5;
    s = A.cast(s,{id:'whisper',target:'Мара'},good).state;
    const input = {id:'empathy',target:'Мара',technique:'precise'};
    assert.match(A.preview(s,input).text,/Сопереживание/);
    const res = A.cast(s,input,good);
    assert.equal(E.energyOf(s)-E.energyOf(res.state),3);
    assert.equal(A.combination(s.npcs.oleg,'empathy'),undefined);
    assert.equal(A.magicContext(res.state).length,2);
    A.witnessMagic(res.state,[{name:'Мара',target:'Мара',spell:'Эмпатия',quote:'Мара заметила чары.'}],'Мара заметила чары.');
    assert.equal(res.state.npcs.mara.magicMemory,undefined);
    const quote = 'Мара поняла, что это Эмпатия.';
    A.witnessMagic(res.state,[{name:'Мара',target:'Мара',spell:'Эмпатия',quote}],quote);
    assert.equal(res.state.npcs.mara.magicMemory.quote,quote);
});
