import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../public/scripts/elephant/game/engine.js';
import { localPlanConsequences, updateNpcPlan } from '../public/scripts/elephant/game/npc-plans.js';

const promise = 'Ира обещала забрать рацию и через час оставить её на стойке.';
const plan = () => ({
    op:'set', goal_ru:'Вернуть рацию', step_ru:'Забрать рацию', after_minutes:30,
    destination_ru:'Мастерская', notice_ru:'Пустой чехол', notice_place_ru:'Мастерская',
    next:{ step_ru:'Оставить рацию', after_minutes:60, destination_ru:'Отель',
        notice_ru:'Рация на стойке', notice_place_ru:'Отель', evidence:promise },
});
function world() {
    const s = E.newState({ eroge:false, location:'Парк' });
    s.time = '2026-03-13T21:40';
    return E.applyReport(s, { minutes:0, npcs:[{ name:'Ира', plan:plan() }] }, { reply:promise }).state;
}
test('two deadlines are independent of turn size, no early evidence or forced reunion', () => {
    const start = world();
    const halfway = E.applyReport(start, { minutes:31, location_ru:'Мастерская', npcs:[] }).state;
    assert.equal(halfway.npcs.ира.plan.dueAt, '2026-03-13T23:10');
    assert.deepEqual(localPlanConsequences(halfway), ['Пустой чехол']);
    assert.equal(halfway.npcs.ира.present, false);
    const end = E.applyReport(halfway, { minutes:59, location_ru:'Отель' }).state;
    const jump = E.applyReport(start, { minutes:120, location_ru:'Отель', npcs:[] }).state;
    assert.deepEqual(end.npcs.ира.planNotices, jump.npcs.ира.planNotices);
    assert.deepEqual(localPlanConsequences(end), ['Рация на стойке']);
    assert.equal(start.npcs.ира.plan.completedAt, undefined);
    assert.equal(start.npcs.ира.planNotices, undefined);
});
test('blocked plans resume from release, cancelled and unsupported steps never happen', () => {
    const start = world();
    E.status.add(start.npcs.ира,'asleep',{ left:4 });
    const blocked = E.applyReport(start, { minutes:120 }).state;
    assert.equal(blocked.npcs.ира.plan.completedAt, undefined);
    blocked.npcs.ира.statuses = [];
    const free = E.applyReport(blocked, { minutes:5 }).state;
    assert.equal(free.npcs.ира.plan.dueAt, E.advanceTime(free.time, 60));
    updateNpcPlan(free.npcs.ира, { op:'close' }, free.time);
    assert.equal(E.applyReport(free,{ minutes:120 }).state.npcs.ира.planNotices.length, 1);
    const npc = { name:'Ира' };
    updateNpcPlan(npc, plan(), free.time, 'Она ничего не обещала.');
    assert.equal(npc.plan.next, null);
});
test('a discovery needs visible evidence and never repeats or leaks the offscreen actor', () => {
    const s = E.applyReport(world(), { minutes:120, location_ru:'Отель', npcs:[] }).state;
    const evidence = 'На стойке мигает рация.';
    const report = { discoveries:[{ number:1, evidence }] };
    assert.match(E.narratorBlock(s), /Рация на стойке/);
    const missed = E.applyReport(s, report, { reply:'Пока тихо.' });
    assert.equal(localPlanConsequences(missed.state).length, 1);
    const seen = E.applyReport(s, report, { reply:evidence });
    assert.deepEqual(seen.notes.find(n => n.kind === 'discovery'), { kind:'discovery', place:'Отель', text:evidence });
    assert.deepEqual(localPlanConsequences(seen.state), []);
    assert.doesNotMatch(E.narratorBlock(seen.state), /Рация на стойке/);
    assert.equal(E.applyReport(seen.state, report, { reply:evidence }).notes.some(n => n.kind === 'discovery'), false);
    assert.deepEqual(E.applyReport(s, report, { reply:evidence, advanceStatuses:false }).state, s);
});
test('private traces stay hidden, combat postpones discovery', () => {
    const s = E.applyReport(world(), { minutes:120, location_ru:'Отель', npcs:[] }).state;
    s.secrets = [{ fact:'Рация на стойке', literals:[], knownBy:['ира'] }];
    assert.deepEqual(localPlanConsequences(s), []);
    assert.doesNotMatch(E.narratorBlock(s), /Рация на стойке/);
    s.secrets = [];
    s.enc = { status:'active' };
    assert.deepEqual(localPlanConsequences(s), []);
});
test('an overnight weekday shift can suggest a one-turn crossing without creating a witness', () => {
    const s = world();
    const n = s.npcs.ира;
    delete n.plan;
    n.present = false;
    n.schedule = [{ days:'weekdays', from:'22:00', to:'03:00', where_ru:'Отель', doing_ru:'дежурит' }];
    const a = E.applyReport(s, { minutes:180, location_ru:'Отель', npcs:[] }).state;
    assert.equal(a.crossing.name, 'Ира');
    assert.equal(a.npcs.ира.present, false);
    assert.match(E.narratorBlock(a), /дежурит/);
    assert.equal(E.applyReport(a, { minutes:5 }).state.crossing, undefined);
    assert.equal(E.activityAt(n, '2026-03-16T01:00'), null);
});

test('visible completion advances only the evidenced first action, without replay or forged traces', () => {
    const s = world();
    const evidence = 'Ира забрала рацию из мастерской.';
    const report = { minutes:5, npcs:[{ name:'Ира', plan:{ op:'advance', evidence } }] };
    assert.match(E.extractorPrompt({state:s}), /queued next: Оставить рацию/);
    const forged = E.applyReport(s, report, { reply:'Мимо прошли двое.' }).state;
    assert.equal(forged.npcs.ира.plan.step, 'Забрать рацию');
    const advanced = E.applyReport(s, report, { reply:evidence }).state;
    assert.equal(advanced.npcs.ира.plan.step, 'Оставить рацию');
    assert.equal(advanced.npcs.ира.plan.dueAt, '2026-03-13T22:45');
    assert.equal(advanced.npcs.ира.planNotices, undefined);
});
