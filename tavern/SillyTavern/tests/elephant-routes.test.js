import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../public/scripts/elephant/game/engine.js';
import * as ST from '../public/scripts/elephant/game/status.js';
import { routes } from '../public/scripts/elephant/game/routes.js';

const name = 'Анна';
const fresh = () => E.newState({ eroge: true, location: 'Галерея' });
const npc = s => E.resolveNpc(s, name);
function beat(s, kind, quote, player = '', playerText = player) {
    return E.applyReport(s, { npcs: [{ name }], beats: [{ name, kind, quote, player }] }, { reply: quote, playerText }).state;
}

for (const id of Object.keys(routes)) test(id + ' needs distinct developments and a player decision; endings persist', () => {
    const first = beat(fresh(), id, 'Она предложила условие');
    assert.equal(npc(beat(first, id, 'Она предложила условие')).route.phase, 0);
    const fork = beat(first, id, 'Условие стало сложнее');
    assert.equal(npc(fork).route.phase, 1);
    assert.equal(npc(beat(fork, 'commit', 'Она кивнула', 'Я принимаю', 'Не сегодня')).route.phase, 1);
    const pact = beat(fork, 'commit', 'Она кивнула', 'Я принимаю');
    assert.equal(npc(pact).route.phase, 2);
    const end = beat(pact, 'reveal', 'Теперь все знают', 'Я признаюсь');
    assert.equal(npc(end).route.end, routes[id][3]);
    assert.deepEqual(npc(beat(end, 'wager', 'Ещё одно пари')).route, npc(end).route);
    assert.equal(npc(beat(fork, 'leave', 'Она ушла', 'Всё кончено')).route.end, 'Разрыв');
    assert.equal(npc(fork).route.phase, 1);
});

test('hurt and suspicion can coexist and change the outcome of betrayal', () => {
    let s = beat(beat(fresh(), 'mask', 'Тайный знак'), 'mask', 'Вторая встреча');
    s = beat(s, 'commit', 'Она согласна', 'Я согласен');
    assert.equal(npc(beat(s, 'betray', 'Обещание нарушено')).route.phase, 2);
    s = beat(s, 'slight', 'Обида осталась');
    s = beat(s, 'doubt', 'Она усомнилась');
    assert.ok(npc(s).tension.hurt && npc(s).tension.suspicion);
    assert.equal(npc(beat(s, 'betray', 'Обещание нарушено')).route.end, 'Разбитое обещание');
    assert.ok(npc(beat(s, 'repair', 'Они помирились')).tension.hurt < npc(s).tension.hurt);
});

test('exposure requires evidence, escalates locally and never grants knowledge', () => {
    const reply = 'В коридоре раздались шаги';
    const report = { npcs: [{ name }], exposure: { sources: ['sound', 'sound', 'other'], quote: reply } };
    const step = (s, roll, extra = {}) => E.applyReport(s, { ...report, ...extra }, { reply, random: () => roll }).state;
    const s = step(fresh(), 0.9);
    assert.equal(s.exposure.chance, 14);
    const hit = step(s, 0.17);
    assert.equal(hit.exposure.chance, 23);
    assert.match(E.narratorBlock(hit), /"nearMiss":true/);
    assert.deepEqual(npc(hit).knows, {});
    assert.equal(step(hit, 0).exposure.hit, false);
    assert.equal(step(s, 0.17, { location_ru: 'Двор' }).exposure.chance, 14);
    assert.equal(step(s, 0, { exposure: null }).exposure, undefined);
    assert.equal(E.applyReport(s, report, { reply: 'Тишина' }).state.exposure, undefined);
    assert.deepEqual(E.applyReport(s, report, { advanceStatuses: false }).state.exposure, s.exposure);
});

test('only evidenced witnesses learn a specific stage, irrespective of NPC order', () => {
    const reply = 'Анна увидела поцелуй Лии';
    const fact = { name: 'Лия', stage: 'kiss', how: 'saw', quote: reply };
    function observe(facts, state = fresh()) {
        return E.applyReport(state, { npcs: [{ name, learned_about: facts }, { name: 'Лия', start_stage: 7, intimacy: ['kiss'] }] }, { reply }).state;
    }
    const s = observe(['Лия', { ...fact, quote: 'Этого нет в ответе' }]);
    assert.deepEqual(npc(s).knows, {});
    assert.equal(npc(observe([fact])).knows['лия'], 2);
    ST.add(npc(s), 'asleep', { left: 2 });
    assert.deepEqual(npc(observe([fact], s)).knows, {});
});

test('mode off and unsupported evidence do not open routes', () => {
    const s = beat(E.newState({ eroge: false }), 'mask', 'Тайный знак');
    assert.equal(npc(s).route, undefined);
    assert.doesNotMatch(E.extractorPrompt({ state: s, user: 'Ира' }), /"beats"/);
    const unsupported = E.applyReport(fresh(), { npcs: [{ name }], beats: [{ name, kind: 'wager', quote: 'Новое пари' }] }, { reply: 'Нет <!--Новое пари-->' });
    assert.equal(npc(unsupported.state).route, undefined);
});

test('a scheduled arrival adds pressure without making a witness', () => {
    const s = fresh();
    s.time = '2026-03-01T10:00';
    s.npcs['ли'] = E.ensureNpc({ name: 'Ли', present: false, schedule: [{ days: 'all', from: '10:10', to: '12:00', where_ru: 'Галерея' }] });
    const quote = 'Здесь слишком тонкие стены';
    const result = E.applyReport(s, { minutes: 0, npcs: [{ name }], exposure: { sources: ['sound'], quote } }, { reply: quote });
    assert.deepEqual(result.state.exposure.sources, ['sound', 'return']);
    assert.deepEqual(result.state.npcs['ли'].knows, {});
    assert.equal(result.state.npcs['ли'].present, false);
});
