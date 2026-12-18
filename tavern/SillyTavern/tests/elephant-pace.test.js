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
