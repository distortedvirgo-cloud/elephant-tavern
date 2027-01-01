import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../public/scripts/elephant/game/engine.js';
import * as X from '../public/scripts/elephant/game/encounter.js';
import * as A from '../public/scripts/elephant/game/abilities.js';
import * as ST from '../public/scripts/elephant/game/status.js';

const make = () => E.ensureState(E.newState({ eroge: false, location: 'Площадь', money: 50 }));
const fight = opts => X.startEncounter(make(), { kind: 'combat', partner: 'Рен', ...opts });
const win = { dice: [6, 6] };
const move = (s, kind) => X.playableOptions(s).find(o => o.kind === kind);

test('an OOC snapshot cannot advance the world even with a stray tracker report', () => {
    const s = fight();
    s.pending.push('gift');
    ST.add(s, 'poisoned', { left: 2 });
    const copy = structuredClone(s);
    const result = E.applyReport(s, { scene_changed: true, harm: 2, minutes: 240 }, {
        advanceStatuses: false, trackerLine: { location: 'Other' },
    });
    assert.deepEqual(result, { state: copy, notes: [], events: [] });
    assert.notEqual(result.state, s);
    assert.deepEqual(s, copy);
});

test('each variant has playable local actions after a reload without a helper', () => {
    for (const [variant, v] of Object.entries(X.VARIANTS)) {
        const s = JSON.parse(JSON.stringify(fight({ variant, kind: v.kind })));
        assert.equal(s.enc.variant, variant);
        const cards = X.playableOptions(s);
        assert.ok(cards.length >= 2);
        for (const card of cards) {
            assert.ok(E.SKILLS[card.skill]);
            const { state, round } = X.resolveRound(s, card, win);
            assert.equal(round.round, 1);
            assert.equal(state.log[0].total, 12 + round.mod);
            assert.ok(Object.values(state.enc.bars).every(Number.isFinite));
            assert.equal(s.enc.round, 0);
        }
    }
});

test('both sides of a chase move in the intended direction without losing the target bar', () => {
    for (const role of ['chaser', 'fleeing']) {
        const s = fight({ variant: 'chase', role });
        const before = X.targetOf(s.enc).bar;
        const { state } = X.resolveRound(s, move(s, 'flee'), win);
        assert.equal(X.targetOf(state.enc).bar, before);
        assert.equal(state.enc.bars.foe, undefined);
        assert.equal(state.enc.bars.distance, role === 'chaser' ? 0 : 100);
        assert.equal(state.enc.status, 'won');
    }
});

test('protecting an ally leaves both their bar and enemy strength intact', () => {
    const s = X.addTarget(fight(), 'Ли', 'ally');
    const before = s.enc.bars.foe;
    ST.add(X.targetOf(s.enc), 'bound');
    const { state, round } = X.resolveRound(s, move(s, 'defend'), win);
    assert.equal(round.hitAlly, false);
    assert.equal(X.targetOf(state.enc).bar, 100);
    assert.equal(state.enc.bars.foe, before);
    assert.equal(ST.has(X.targetOf(state.enc), 'bound'), false);
});

test('incapacitation prevents actions until the actual story turn expires', () => {
    let s = fight();
    const attack = move(s, 'attack');
    ST.add(s, 'asleep', { left: 2 });
    for (let i = 0; i < 2; i++) {
        assert.deepEqual(X.playableOptions(s), []);
        assert.equal(X.resolveRound(s, attack, win).round, null);
        s = E.applyReport(s, null).state;
    }
    assert.ok(move(s, 'attack'));
    ST.add(s, 'bound');
    assert.equal(move(s, 'attack'), undefined);
    assert.equal(X.resolveRound(s, attack, win).round, null);
    assert.ok(move(s, 'defend'));
});

test('cards require an exact inventory match and only expend consumables', () => {
    const item = { kind: 'item', skill: 'lore', ru: 'Использовать', item: 'Ключ' };
    const s = fight({ options: [item] });
    E.addItem(s, 'Ключ от дома');
    assert.equal(move(s, 'item'), undefined);
    assert.equal(X.resolveRound(s, item, win).round, null);
    E.addItem(s, 'Ключ');
    assert.ok(move(s, 'item'));
    const used = X.resolveRound(s, item, win).state;
    assert.deepEqual(used.items, s.items);
    E.addItem(s, { name: 'Порошок', qty: 2, consumable: true });
    assert.equal(X.resolveRound(s, { ...item, item: 'Порошок' }, win).state.gear.Порошок.qty, 1);
});

test('the previous telegraphed move cannot repeat after a failed helper request', () => {
    const s = fight({ intent: { who: 'Рен', ru: 'Удерживает', inflict: 'bound' } });
    const { state, round } = X.resolveRound(s, move(s, 'defend'), { dice: [5, 4] });
    assert.equal(round.intent.inflict, 'bound');
    assert.equal(state.enc.intent, null);
    assert.equal(X.defaultIntent(state.enc).inflict, '');
    assert.ok(X.playableOptions(state).length);
});

test('ability preview matches all 36 possible rolls and does not spend anything', () => {
    const base = make();
    base.abilityWorld = A.worldRules(null, 'wizard');
    base.npcs.ren = E.ensureNpc({ name: 'Рен', present: true });
    const s = A.learn(base, 'paralysis');
    const input = { id: 'paralysis', target: 'Рен' };
    const copy = structuredClone(s);
    const preview = A.preview(s, input);
    let wins = 0;
    for (let i = 0; i < 36; i++) {
        const values = [Math.floor(i / 6) / 6, (i % 6) / 6];
        const res = A.cast(s, input, { rng: () => values.shift() });
        wins += Number(res.ok);
        assert.equal(res.state.log.length, 1);
        assert.match(res.state.journal[0].sub, /−2 ⚡/u);
        assert.equal(A.preview(res.state, input).available, false);
    }
    assert.equal(preview.percent, Math.round(100 * wins / 36));
    assert.deepEqual(s, copy);
});

test('trading rejects stale stock and handles a stack of reusable goods one at a time', () => {
    const s = make();
    s.shop = { available: true, turn: 0, location: s.location, items: [{ name_ru: 'Шарф', price: 20, qty: 2 }] };
    assert.ok(E.purchase(s, 0, 'Ли'));
    assert.equal(s.money, 30);
    assert.ok(E.sellItem(s, 'Шарф'));
    assert.equal(s.gear.Шарф.qty, 1);
    const cash = s.money;
    s.location = 'Дом';
    assert.equal(E.purchase(s, 0, 'Ли'), null);
    s.location = s.shop.location;
    s.turn = 30;
    assert.equal(E.purchase(s, 0, 'Ли'), null);
    assert.equal(s.money, cash);
});

test('a treatment is usable for bleeding without a wound', () => {
    const s = make();
    E.addItem(s, { name: 'Бинт', effect: 'heal' });
    assert.equal(E.canConsume(s, 'Бинт'), false);
    ST.add(s, 'bleeding');
    assert.equal(E.canConsume(s, 'Бинт'), true);
    assert.ok(E.consumeItem(s, 'Бинт'));
    assert.equal(ST.has(s, 'bleeding'), false);
});

test('tracker payments keep the player’s direction in the balance, ledger and notification', () => {
    for (const [amount, why] of [[-12, 'за два напитка'], [12, 'за доставку']]) {
        const s = make();
        s.money = 65;
        const { state, notes } = E.applyReport(s, {
            money_ops: [{ amount, kind: 'payment', who: 'Vera', why_ru: why }],
        });
        assert.equal(state.money, 65 + amount);
        assert.equal(state.ledger.at(-1).amount, amount);
        assert.equal(notes.find(n => n.kind === 'money').delta, amount);
    }
});

test('payments still respect the available balance and the income cap', () => {
    const s = make();
    assert.equal(E.moneyOp(s, { amount: -90, kind: 'payment', why_ru: 'за комнату' }), -50);
    assert.equal(s.money, 0);
    const cap = E.incomeCap(s);
    assert.equal(E.moneyOp(s, { amount: cap + 1, kind: 'payment', why_ru: 'за работу' }), cap);
    assert.equal(s.money, cap);
});

test('a tracker echo of a transaction does not duplicate stock, payments or consumption', () => {
    let s = make();
    const pack = { name_ru: 'Бинт', price: 18, qty: 3, effect: 'heal' };
    s.shop = { available: true, turn: 0, location: s.location, items: [pack] };
    E.purchase(s, 0, 'Ли');
    s = E.applyReport(s, { money_ops: [{ amount: -18, kind: 'purchase', why_ru: 'Бинт' }], items_gained: [pack] }).state;
    assert.equal(s.money, 32);
    assert.equal(s.gear.Бинт.qty, 3);
    ST.add(s, 'bleeding');
    E.consumeItem(s, 'Бинт');
    const echo = { items_used: ['бинт'] };
    s = E.applyReport(s, echo, { advanceStatuses: false }).state;
    s = E.applyReport(s, echo).state;
    assert.equal(s.gear.Бинт.qty, 2);
    s = E.applyReport(s, echo).state;
    assert.equal(s.gear.Бинт.qty, 1);
});

test('a reusable tool survives reported use and is removed only on explicit loss', () => {
    const s = make();
    E.addItem(s, 'Карманный фонарь');
    const next = E.applyReport(s, { items_used: ['Карманный фонарь'], items_lost: ['фонарь'] }).state;
    assert.deepEqual(next.items, s.items);
    assert.deepEqual(E.applyReport(next, { items_lost: ['Карманный фонарь'] }).state.items, []);
});

test('without classification a spoken or defensive action does not become an attack', () => {
    const { enc } = fight();
    for (const [text, kind] of [['«Стой!»', 'talk'], ['Убегаю', 'flee'], ['Прикрываю Ли', 'defend'], ['I dodge', 'defend'], ['I ask for help', 'talk']]) {
        assert.equal(X.freeOption(enc, text, {}).kind, kind);
    }
    assert.equal(X.freeOption(enc, 'Бью', null).kind, 'attack');
    assert.equal(X.freeOption(enc, 'Убегаю', { kind: 'trick', en: 'Something else' }).en, 'Убегаю');
});
