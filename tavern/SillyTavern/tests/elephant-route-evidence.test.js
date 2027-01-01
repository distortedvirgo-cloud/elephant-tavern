import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../public/scripts/elephant/game/engine.js';
import { resolveTravel } from '../public/scripts/elephant/game/route-arrival.js';

const journey = { path:['Дом','Башня'], legs:[10], minutes:10 };
function start() {
    const s = E.newState({ time:'2026-03-15T10:00', location:'Дом', eroge:false });
    s.npcs.ира = E.ensureNpc({
        name:'Ира', present:false,
        plan:{goal:'Передать посылку',step:'Встретиться',destination:'Башня',dueAt:'2026-03-15T10:30',known:true,leaves:true},
    });
    return s;
}
const claim = reply => ({minutes:10, npcs:[], location_ru:'Башня', journey:{at:'Башня',quote:reply}});
const travel = reply => E.applyReport(start(),claim(reply),{
    reply, journey, userName:'Саша', autoPace:true, elapsed:10,
}).state;

test('a later prediction must not charge the trip for a second event or prematurely complete an NPC plan', () => {
    for (const reply of [
        'Ты вошёл в Башню, а через 2 часа придёт стража.',
        'Ты вошёл в Башню, но Ира придёт только через 30 минут.',
        'Саша вошла в Башню. Поезд отправится через час.',
        'You reach the Tower, but the ship leaves in 2 hours.',
        'You entered the Tower, where the guard will change in 45 minutes.',
    ]) {
        const s = travel(reply);
        assert.equal(s.location,'Башня',reply);
        assert.equal(s.time,'2026-03-15T10:10',reply);
        assert.equal(s.npcs.ира.plan.completedAt,undefined,reply);
    }
});

test('qualifying the next action or the person waiting does not undo an actual arrival', () => {
    for (const reply of [
        'Через 10 минут ты вошёл в Башню, где тебя уже ждёт Ира.',
        'Ты уже в Башне, можешь снять пальто.',
        'Ты в Башне, можешь снять пальто, если захочешь.',
        'Саша вошла в Башню, где её, возможно, ждёт Ира.',
        'You entered the Tower, where Mira might be waiting.',
        'You are in the Tower and can take off your coat.',
    ]) assert.equal(travel(reply).location,'Башня',reply);
});

test('a modal, conditional or another speaker still cannot establish a visit even with a tracker claim', () => {
    for (const reply of [
        'Если поторопишься, ты уже в Башне.',
        'Ты вошёл бы в Башню, если бы дверь была открыта.',
        'В Башне тебя ждёт Мира.',
        'Возможно, ты уже в Башне.',
        'Ты на мгновение представляешь Башню.',
        'Мира сказала, что ты уже в Башне.',
        'Ты в Башне, если успеешь добежать.',
        'Ты в Башне через 20 минут, если выйдешь сейчас.',
        'Мира вошла в Башню через 15 минут.',
        'If you reach the Tower, the ship leaves in 2 hours.',
        'Perhaps you are already in the Tower.',
        'You could reach the Tower in 10 minutes.',
        'You reach the Tower if you take the bridge.',
    ]) assert.equal(travel(reply).location,'Дом',reply);
});

test('a duration is taken only from the movement, including a named hero, repeated descriptions and a bare suffix', () => {
    for (const [reply,minutes] of [
        ['Через 18 минут ты вошёл в Башню, где тебя ждёт Ира.',18],
        ['Ровно через 15 минут Саша вошла в Башню, но Ира придёт только через час.',15],
        ['Ты вошёл в Башню через 20 минут.',20],
        ['Через 33 минуты ты вошёл в Башню. Ты уже в Башне.',33],
        ['After 12 minutes, you reach the Tower, where Mira might be waiting.',12],
        ['Half an hour later you arrive at the Tower.',30],
        ['Через полчаса ты на месте.',30],
    ]) {
        const s = travel(reply);
        assert.equal(s.time,E.advanceTime(start().time,minutes),reply);
        assert.equal(Boolean(s.npcs.ира.plan.completedAt),minutes >= 30,reply);
    }
});

test('a valid earlier stop counts when the final destination is only mentioned in passing', () => {
    const route = {path:['Дом','Мост','Башня'],legs:[10,20],minutes:30};
    const reply = 'Через 9 минут ты дошёл до Моста, где тебе сообщают, что в Башню пустят через час.';
    const result = resolveTravel(start(), { reply, report:claim(reply), journey:route });
    assert.equal(result.location,'Мост');
    assert.equal(result.elapsed,9);
    assert.equal(result.partial,true);
});
