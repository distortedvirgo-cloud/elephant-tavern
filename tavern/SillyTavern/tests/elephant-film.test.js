import test from 'node:test';
import assert from 'node:assert/strict';
import { chooseBeat } from '../public/scripts/elephant/voices/beats.js';
import { sceneCue } from '../public/scripts/elephant/voices/director.js';
import { parseSceneJson, ambientFor } from '../public/scripts/elephant/stage/scene.js';

test('light transitions use the visible viewpoint, never a prediction or another character', () => {
    for (const sentence of ['Ты теряешь сознание.', 'Ты потеряла сознание.', 'You blacked out.']) {
        assert.equal(chooseBeat([sentence]).fx, 'blackout');
    }
    for (const sentence of ['Ты очнулась в поезде.', 'Ты просыпаешься.', 'You woke up.']) {
        assert.equal(chooseBeat([sentence]).fx, 'wake');
    }
    for (const sentence of ['«Ты потерял сознание?»', 'Если ты потеряешь сознание, позови меня.', 'Ты не теряешь сознание.', 'Она проснулась.', 'Ты очнулся?']) {
        assert.equal(chooseBeat([sentence]), null);
    }
});

test('interruptions require a cutoff and a change of speaker', () => {
    assert.deepEqual(chooseBeat(['Анна: «Да, но—»', 'Лев: «Погоди!»']), {index:1,fx:'interrupt'});
    const lines = ['«I thought—»', '“Come in.”'];
    assert.equal(chooseBeat(lines, {cast:['A','B']}).fx, 'interrupt');
    assert.equal(chooseBeat(lines, {cast:['A','A']}), null);
    assert.equal(chooseBeat(lines, {cast:['A']}), null);
    assert.equal(chooseBeat(['Она: «Да…»', 'Он: «Ясно.»']), null);
});

test('an incoming message is inline and does not override a separate directed beat', () => {
    const lines = ['Новое сообщение от Анны. «Иду!»', 'Дверь открылась.'];
    assert.deepEqual(chooseBeat(lines), {index:0,fx:'incoming'});
    assert.deepEqual(chooseBeat(lines,{beat:1,fx:'signal'},true), {index:0,fx:'incoming'});
    assert.deepEqual(chooseBeat(lines,{beat:2,fx:'reveal'},true), {index:1,fx:'reveal'});
    assert.equal(chooseBeat(['Он пообещал написать сообщение.']), null);
});

test('a short arrival treatment is distinct from elapsed time and impacts', () => {
    const now = '2026-04-18T19:45';
    assert.deepEqual(sceneCue([], 'Переулок', null, now), {kind:'arrival', title:'Переулок', detail:'19:45'});
    assert.equal(sceneCue([{kind:'time_cut',minutes:130,time:now}],'Переулок',null,now).kind,'cut');
    assert.equal(sceneCue([], 'Переулок', {impact:'freeze'}, now).kind, 'freeze');
});

test('clock-only updates preserve a known room and never replay effects', () => {
    const previous = { location:'Кафе', mood:'mystery', intensity:0, time:'dusk', indoor:true, weather:'rain', events:['hit'] };
    const scene = parseSceneJson('{"time":"night"}',previous);
    assert.deepEqual(scene,{...previous, events:[], time:'night',changed:false, source:'llm'});
    assert.ok(!ambientFor(scene).includes('rain'));
    const outside = parseSceneJson('{"location":"Сквер","indoor":false}',scene);
    assert.ok(ambientFor(outside).includes('rain'));
    const next = parseSceneJson('{"location":"Холл"}',outside);
    assert.ok(!ambientFor(next).includes('rain'));
});

test('invalid scene attributes cannot become visual or sound events', () => {
    const scene = parseSceneJson('{"time":"valueOf","mood":"__proto__","weather":"constructor","events":["toString",null,"hit"]}');
    assert.deepEqual([scene.time,scene.mood,scene.weather,scene.events],['day','calm','clear',['hit']]);
});
