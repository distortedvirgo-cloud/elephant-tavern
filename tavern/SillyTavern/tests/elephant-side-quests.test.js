import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../public/scripts/elephant/game/engine.js';

const cue = 'Кузнец предлагает отнести его посылку мельнику.';
const candidate = {
    key: 'deliver blacksmith parcel to miller', title_ru: 'Посылка мельнику', summary_ru: 'Отнести посылку.',
    evidence: cue, giver: 'Кузнец', hook_en: 'Deliver the blacksmith’s parcel to the miller.',
    reward_money: 5, reward_xp: 4,
};
const start = () => E.ensureState({ ...E.newState({ location: 'Кузница' }), turn: 15 });
const goalReport = { goals: [{ title_ru: candidate.title_ru, status: 'new' }] };

test('only latest visible evidence may open an optional offer, and not during an encounter', () => {
    const s = start();
    assert.equal(E.questCue({ side_quest_cue: cue }, 'Герой вышел из города.'), null);
    assert.equal(E.questCue({ side_quest_cue: 'Кузнец' }, cue), null);
    assert.equal(E.questCue({ side_quest_cue: cue }, cue), cue);
    assert.equal(E.addOffer(s, { ...candidate, evidence: 'unrelated' }, cue), null);
    assert.equal(E.addOffer(s, null, cue), null);
    s.enc = { kind: 'combat' };
    assert.equal(E.addOffer(s, candidate, cue), null);
    delete s.enc;
    assert.ok(E.addOffer(s, candidate, cue));
    assert.equal(E.addOffer(s, candidate, cue), null);
    assert.deepEqual(s.goals, []);
    assert.doesNotMatch(E.narratorBlock(s), /SIDE QUEST HOOK|Deliver the blacksmith/);
});

test('accept button creates a linked active quest; tracker cannot auto-accept it', () => {
    const s = start();
    const o = E.addOffer(s, candidate, cue);
    const tracked = E.applyReport(s, goalReport, { playerText: 'Куда ведёт эта дорога?' }).state;
    assert.equal(tracked.offers[0].status, 'offered');
    assert.deepEqual(tracked.goals, []);
    assert.ok(E.acceptOffer(tracked, o.id, 'Игрок'));
    assert.equal(tracked.goals[0].offer, o.id);
    assert.equal(tracked.offers[0].status, 'taken');
    assert.equal(E.acceptOffer(tracked, o.id), null);
    const done = E.applyReport(tracked, { goals: [{ title_ru: candidate.title_ru, status: 'done' }] }).state;
    assert.equal(done.offers[0].status, 'done');
    assert.equal(done.money, 5);
});

test('declining persists and blocks the same quest under a different title or key', () => {
    const s = start();
    const o = E.addOffer(s, candidate, cue);
    assert.equal(E.declineOffer(s, o.id), true);
    const restored = E.ensureState(JSON.parse(JSON.stringify(s)));
    restored.turn += 20;
    assert.equal(E.addOffer(restored, { ...candidate, title_ru: 'Услуга кузнецу' }, cue), null);
    assert.equal(E.addOffer(restored, { ...candidate, key: 'blacksmith errand', title_ru: 'Услуга кузнецу' }, cue), null);
    assert.match(E.narratorBlock(restored), /do not bring back/);
    const tracked = E.applyReport(restored, goalReport, { playerText: 'Иду дальше.' }).state;
    assert.deepEqual(tracked.goals, []);
    assert.equal(tracked.offers[0].status, 'declined');
    const unrelated = E.applyReport(tracked, { goals: [{ title_ru: 'Найти сестру', status: 'new' }] }).state;
    assert.equal(unrelated.goals[0].title, 'Найти сестру');
    const newCue = 'Мельник просит починить сломанную дверь.';
    assert.ok(E.addOffer(unrelated, { ...candidate, title_ru: 'Починить дверь', key: 'repair mill door',
        hook_en: 'Repair the mill door.', evidence: newCue }, newCue));
    assert.equal(unrelated.offers[0].status, 'declined');
});

test('an explicit reply can decline or accept; a made-up or tentative answer cannot', () => {
    const s = start();
    const { id } = E.addOffer(s, candidate, cue);
    const decision = (action, evidence) => ({ ...goalReport, side_quest_decision: { id, action, evidence } });
    const pass = (action, evidence, playerText) => E.applyReport(s, decision(action, evidence), { playerText }).state;
    assert.equal(pass('decline', 'Не возьмусь.', 'Не возьмусь.').offers[0].status, 'declined');
    assert.equal(pass('accept', 'Берусь за посылку.', 'Берусь за посылку.').offers[0].status, 'taken');
    assert.equal(pass('accept', 'Возможно.', 'Возможно.').offers[0].status, 'offered');
    assert.equal(pass('accept', 'Берусь за посылку.', 'Продолжаю разговор.').offers[0].status, 'offered');
});

test('pending offers expire on scene change or timeout; legacy accepted progress survives', () => {
    const s = start();
    E.addOffer(s, candidate, cue);
    const moved = E.applyReport(s, { location_ru: 'Мельница', scene_changed: true }).state;
    assert.equal(moved.offers[0].status, 'expired');
    assert.equal(E.acceptOffer(moved, moved.offers[0].id), null);
    s.turn += 4;
    assert.equal(E.ensureState(s).offers[0].status, 'expired');
    s.offers.push({ id: 'old-pending', status: 'offered' }, { id: 'old-taken', status: 'taken' });
    assert.deepEqual(E.ensureState(s).offers.map(o => o.status), ['expired', 'expired', 'taken']);
});
