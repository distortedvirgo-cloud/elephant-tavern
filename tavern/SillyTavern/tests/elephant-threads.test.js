import test from 'node:test';
import assert from 'node:assert/strict';
import { advanceThreads, nextThread, threadContext } from '../public/scripts/elephant/game/threads.js';
import { enableTrace, records, trace } from '../public/scripts/elephant/stage/diagnostics.js';

test('branch-local threads use public evidence, rotate outside encounters, and close', () => {
    const s = {storySteps:1};
    const quote = 'За дверью звякнул звонок.';
    const event = {phase:'open',title:'Звонок',quote};
    assert.deepEqual(advanceThreads(s,[event],'Тихо.'),[]);
    assert.deepEqual(advanceThreads(s,[event,event],quote),['Звонок']);
    const [{id}] = threadContext(s);
    assert.equal(nextThread(s),null);
    s.storySteps = 6;
    assert.equal(nextThread(s).id,id);
    assert.equal(nextThread({...s,enc:{}}),null);
    const line = 'Это был почтальон.';
    advanceThreads(s,[{id,phase:'close',quote:line}],line);
    assert.equal(threadContext(s).length,0);
    assert.equal(s.threads[0].beats.length,2);
});

test('debug recording requires opt-in, is bounded, redacted and local to one chat', () => {
    const chat = [];
    trace(chat,'off')('ignored');
    assert.equal(records(chat),undefined);
    enableTrace(chat,true);
    for(let i=0;i<20;i++) trace(chat,'test','Bearer private-value')('ok','sk-private-value',{usage:{total_tokens:12}});
    assert.equal(records(chat).length,16);
    assert.equal(records(chat)[0].tokens,12);
    assert.ok(!JSON.stringify(records(chat)).includes('private-value'));
    assert.equal(records([]),undefined);
    enableTrace(chat,false);
    assert.equal(records(chat),undefined);
});
