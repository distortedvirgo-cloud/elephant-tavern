import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../public/scripts/elephant/game/engine.js';
import * as X from '../public/scripts/elephant/game/encounter.js';

const ST = E.status;
const state = () => E.ensureState(E.newState({ eroge: false, location: 'Архив' }));
const words = 'У героя звенит в ушах после хлопка.';
const extra = {
    who: '{{user}}', id: 'custom', name_ru: 'Звон в ушах', effect_en: 'The ringing muffles quiet noises.',
    effect_ru: 'Тихие звуки трудно различить.', evidence: words, on: true, turns: 3,
};
const step = (s, changes = [], reply = 'Герой переводит дыхание.', extraOpts = {}) =>
    E.applyReport(s, { statuses: changes }, { reply, userName: 'Алекс', ...extraOpts });
const added = () => step(state(), [extra], words);

test('custom effect from an actual scene persists in saves, UI chips and the narrator prompt', () => {
    const { state: started, notes } = added();
    const restored = E.ensureState(JSON.parse(JSON.stringify(started)));
    assert.deepEqual(ST.chips(restored).map(x => [x.name, x.left, x.effect]), [['Звон в ушах', 3, 'Тихие звуки трудно различить.']]);
    assert.match(E.narratorBlock(restored), /The ringing muffles quiet noises/);
    assert.equal(notes.find(x => x.kind === 'status').label, 'Звон в ушах');
    assert.equal(ST.blockOf(restored), null);
    assert.equal(ST.modOf(restored), 0);
    assert.deepEqual(ST.chips(state()), []);
});

test('three completed turns, not OOC messages, consume the custom timer and produce a labelled recovery', () => {
    let { state: s } = added();
    s = step(s, [], 'OOC: Интересно.', { advanceStatuses: false }).state;
    assert.equal(ST.chips(s)[0].left, 3);
    for (const left of [2, 1]) {
        s = step(s).state;
        assert.equal(ST.chips(s)[0].left, left);
    }
    const expired = step(s);
    assert.deepEqual(ST.chips(expired.state), []);
    assert.deepEqual(expired.notes.filter(n => n.kind === 'status_end').map(n => n.label), ['Звон в ушах']);
    assert.match(E.narratorBlock(expired.state), /Звон в ушах has expired/);
});

test('a repeated report never refreshes the same custom status, even on the expiry turn', () => {
    let { state: s } = added();
    for (let i = 0; i < 3; i++) {
        const r = step(s, [{ ...extra, name_ru: 'звон  в  ушах', turns: 30 }], words);
        assert.equal(r.notes.some(n => n.kind === 'status'), false);
        assert.equal(ST.chips(r.state)[0]?.left ?? 0, 2 - i);
        s = r.state;
    }
});

test('only evidenced effects with a recipient and a valid duration can create custom status', () => {
    for (const [change, reply] of [[extra, 'В комнате тихо.'], [extra, '<!-- ' + words + ' -->'],
        [{ ...extra, who: '' }, words], [{ ...extra, turns: -1 }, words],
        [{ ...extra, who: 'Несуществующий прохожий' }, words], [{ ...extra, on: false }, words]]) {
        assert.deepEqual(ST.chips(step(state(), [change], reply).state), []);
    }
    assert.equal(ST.chips(step(state(), [{ ...extra, turns: 100 }], words).state)[0].left, 30);
});

test('built-in effects retain engine rules with model duration or the legacy default', () => {
    const reply = 'Алекс крепко уснул и не реагирует.';
    const builtIn = { who: 'Алекс', id: 'asleep', on: true, evidence: reply };
    const customTime = step(state(), [{ ...builtIn, turns: 2 }], reply).state;
    assert.equal(ST.blockOf(customTime), 'act');
    assert.equal(ST.chips(customTime)[0].left, 2);
    const legacy = step(state(), [builtIn], reply).state;
    assert.equal(ST.chips(legacy)[0].left, ST.STATUSES.asleep.left);
});

test('a participant and their NPC record share one timer, and duration suggestions survive encounter validation', () => {
    const s = state();
    s.npcs.mara = { name: 'Мара', present: true };
    s.enc = { kind: 'combat', status: 'active', participants: [{ name: 'Мара', statuses: [] }] };
    const reply = 'Мара морщится: после хлопка в ушах звенит.';
    const start = step(s, [{ ...extra, who: 'Мара', evidence: reply, turns: 2 }], reply).state;
    assert.equal(ST.chips(start.npcs.mara)[0].left, 2);
    assert.equal(ST.chips(start.enc.participants[0])[0].left, 2);
    const next = step(start).state;
    assert.equal(ST.chips(next.npcs.mara)[0].left, 1);
    assert.equal(ST.chips(next.enc.participants[0])[0].left, 1);
    assert.equal(X.cleanIntent({ inflict: 'stunned', inflict_turns: 2 }).inflict_turns, 2);
    assert.equal(X.cleanOptions([{ en: 'Throw a net', inflict: 'bound', inflict_turns: 6 }], 'combat')[0].inflict_turns, 6);
});

test('the referee can choose a duration before a successful roll applies a known effect', () => {
    const s = state();
    s.npcs.mara = { name: 'Мара', present: true };
    const { state: r, record } = E.resolveCheck(s, {
        skill: 'might', position: 'risky', effect: 'standard', dc: 6, target: 'Мара', inflict: 'bound', inflict_turns: 7,
    }, { dice: [4, 4] });
    assert.equal(record.outcome, 'success');
    assert.equal(ST.chips(r.npcs.mara)[0].left, 7);
    assert.equal(ST.chips(step(r).state.npcs.mara)[0].left, 7); // do not spend a turn in the applying reply
    assert.match(E.extractorPrompt({ state: s, user: 'Алекс', char: 'Мара', userText: 'Жду.', reply: words }), /effect_en/);
});
