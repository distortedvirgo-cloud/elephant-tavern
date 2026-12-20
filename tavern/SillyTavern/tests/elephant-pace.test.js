import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../public/scripts/elephant/game/engine.js';

test('overnight cut advances the clock only once, also without a tracker', () => {
    const s = E.newState({ eroge:false });
    s.time = '2026-03-31T23:30';
    const elapsed = E.elapsedMinutes('Настало утро. <!--elapsed:450-->');
    for (const report of [null, { minutes:5 }]) {
        const { state, notes } = E.applyReport(s, report, { elapsed, trackerLine:{time:s.time} });
        assert.equal(state.time, '2026-04-01T07:00');
        assert.equal(state.scene, s.scene + 1);
        assert.equal(notes.filter(n => n.kind === 'time_cut').length, 1);
    }
    assert.equal(E.applyReport(s, null, { elapsed, advanceStatuses:false }).state.time, s.time);
});
test('ignore malformed, repeated, draft and non-final time hints', () => {
    for (const text of ['<!--elapsed:9999-->','<!--elapsed:30--> more','<think><!--elapsed:60-->','<!--elapsed:20--><!--elapsed:30-->']) assert.equal(E.elapsedMinutes(text), 0);
});

import { pacePrompt, cutLimit } from '../public/scripts/elephant/game/tempo.js';

test('pace changes after repeated beats and respects questions and OOC', () => {
    let s = E.newState({ eroge:false });
    for (let i=0;i<2;i++) s=E.applyReport(s,{scene_beat:'repeat'},{autoPace:true}).state;
    assert.match(pacePrompt(s,'…'), /direction: lead/);
    assert.match(pacePrompt(s,'Почему?'), /direction: focus/);
    assert.equal(pacePrompt(s,'OOC: explain'), '');
    assert.equal(cutLimit(s,'',true),0);
});

test('only known deadlines interrupt waiting, once for all clock sources', () => {
    const s = E.newState({ eroge:false });
    s.time = '2026-03-31T23:30';
    s.npcs.a = E.ensureNpc({ name:'Ира', plan:{dueAt:'2026-04-01T00:15',known:false} });
    assert.equal(cutLimit(s),1440);
    s.npcs.a.plan.known = true;
    for (const opts of [{elapsed:450},{trackerLine:{time:'2026-04-01T07:00'}},{}]) {
        const res = E.applyReport(s,{minutes:450},{autoPace:true,...opts});
        assert.equal(res.state.time,'2026-04-01T00:15');
    }
});

test('actual elapsed interval drives dated scene, sleep and recovery exactly once', () => {
    const base = E.newState({ time:'2026-03-31T23:30' });
    E.strain(base,6);
    for (const report of [null,{minutes:1,stress:-3}]) {
        const { state,notes } = E.applyReport(base,report,{autoPace:true,reply:'Ты проспал всю ночь.',elapsed:420});
        assert.equal(state.time,'2026-04-01T06:30');
        assert.equal(E.energyOf(state),6);
        assert.equal(state.spent,false);
        assert.equal(notes.filter(n => n.kind === 'stress').length,1);
    }
    const a = E.applyReport(base,{minutes:1},{trackerLine:{time:'2026-04-01T07:00'},reply:'Ты проснулся утром.'});
    assert.equal(a.state.scene,1);
    assert.equal(E.energyOf(a.state),6);
    assert.equal(E.energyOf(base),0);
});

test('one known deadline caps both the clock and rest, even for short transitions', () => {
    const base = E.newState({time:'2026-03-31T23:30'});
    E.strain(base,6);
    base.npcs.a = E.ensureNpc({name:'Ира',plan:{dueAt:'2026-04-01T00:15',known:true}});
    const {state} = E.applyReport(base,{minutes:420,stress:-3},{autoPace:true,elapsed:420,reply:'Ты спал семь часов.'});
    assert.equal(E.energyOf(state),1);
    assert.equal(state.time,'2026-04-01T00:15');
    base.npcs.a.plan.dueAt = '2026-03-31T23:33';
    assert.equal(E.applyReport(base,{minutes:8},{autoPace:true}).state.time,'2026-03-31T23:33');
});

test('stale or invalid wall clock never rewinds the campaign, Russian timestamps parse', () => {
    const s = E.newState({ time:'2026-04-01T02:15' });
    for (const time of [s.time,'2026-04-01T01:15','2026-04-01T25:30','2027-04-01T08:30']) {
        assert.equal(E.applyReport(s,{minutes:12},{trackerLine:{time}}).state.time,'2026-04-01T02:27');
    }
    assert.equal(E.parseTrackerLine('[🕐 1 апреля 2026 · 07:30 | 📍Дом | 🌤ясно]').time,'2026-04-01T07:30');
});

test('rest accumulates across adjacent replies only, excludes travel, NPC sleep and intentions', () => {
    const s = E.newState();
    E.strain(s,5);
    for (const reply of ['Анна спала весь день.','Ты собираешься лечь спать.','Вы ехали на автобусе.']) {
        assert.equal(E.applyReport(s,{minutes:180},{reply}).state.stress,5);
    }
    const part = state => E.applyReport(state,{minutes:30,stress:-2},{reply:'Вы отдыхали в тени.'}).state;
    assert.equal(part(s).stress,5);
    assert.equal(part(part(s)).stress,4);
    assert.equal(part(E.applyReport(part(s),{minutes:3}).state).stress,5);
});

test('completed rest in prose works offline, quotation alone does not count', () => {
    const s = E.newState({time:'2026-03-31T23:30'});
    E.strain(s,6);
    const {state} = E.applyReport(s,null,{reply:'Ты проспал 7 часов.'});
    assert.equal(state.time,'2026-04-01T06:30');
    assert.equal(state.stress,0);
    assert.equal(E.applyReport(s,null,{reply:'«Ты проспал 7 часов»',elapsed:420}).state.stress,6);
});

test('helper cannot turn an NPC night into player rest, or spend the same rest twice', () => {
    const s = E.newState();
    E.strain(s,6);
    for (const [quote, expected] of [['Мира спала всю ночь.',6],['Шото проспал всю ночь.',4]]) {
        const report = {minutes:60, stress:-3, rest:{kind:'sleep',minutes:300,quote}};
        assert.equal(E.applyReport(s,report,{reply:quote,userName:'Шото'}).state.stress,expected);
    }
});

test('completed sleep and rest count despite active magic, with one tick per reply', () => {
    for (const npc of [true,false]) {
        const base = E.ensureState(E.newState({time:'2026-03-31T23:30'}));
        base.npcs.a = E.ensureNpc({name:'Анна',present:true});
        E.strain(base,4);
        E.status.addAbility(npc ? base.npcs.a : base, 'empathy', {left:2});
        assert.equal(cutLimit(base),0);
        for (const [kind,quote,minutes,time,energy] of [
            ['sleep','Ты проспал семь часов.',420,'2026-04-01T06:30',6],
            ['rest','Ты спокойно отдыхал в кресле ровно час.',60,'2026-04-01T00:30',3],
        ]) {
            const report = {minutes,stress:0,rest:{kind,minutes,quote}};
            const {state} = E.applyReport(base,report,{autoPace:true,reply:quote});
            assert.equal(state.time,time);
            assert.equal(E.energyOf(state),energy);
            assert.equal((npc ? state.npcs.a : state).statuses[0].left,1);
            const blocked = E.applyReport(base,report,{autoPace:true,contested:true,reply:quote});
            assert.equal(blocked.state.time,'2026-03-31T23:35');
            assert.equal(E.energyOf(blocked.state),2);
        }
        base.npcs.a.plan = {known:true,dueAt:'2026-04-01T00:15'};
        const limited = E.applyReport(base,{minutes:420},{autoPace:true,reply:'Ты проспал семь часов.'});
        assert.equal(limited.state.time,'2026-04-01T00:15');
        assert.equal(E.energyOf(limited.state),3);
    }
});
