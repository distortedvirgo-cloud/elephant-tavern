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
