import test from 'node:test';
import assert from 'node:assert/strict';
import { encounterResult, highlight } from '../public/scripts/elephant/game/notifications.js';

test('ordinary rewards, acquaintances and progress stay in the journal', () => {
    const notes = [{kind:'npc_new'}, {kind:'xp',delta:3}, {kind:'money',delta:100},
        {kind:'rel'}, {kind:'stress'}, {kind:'goal_new'}, {kind:'perk_pick'},
        {kind:'harm',from:2,to:1}, {kind:'clock',from:1,to:2,size:4}, {kind:'status',name:'Анна'}];
    const before = structuredClone(notes);
    assert.equal(highlight(notes), null);
    assert.deepEqual(notes, before);
});

test('show one important consequence even after a long stream of small updates', () => {
    const notes = Array.from({length:9}, () => ({kind:'xp',delta:1}));
    const harm = {kind:'harm',from:0,to:1};
    assert.equal(highlight([...notes,harm,{kind:'level'}]).note,harm);
    const spent = {kind:'spent'};
    assert.equal(highlight([spent,{kind:'enc_result'}]).note,spent);
    for (const n of [{kind:'limit'}, {kind:'risk',hit:true}, {kind:'status',name:''},
        {kind:'goal_failed'}, {kind:'clock',from:3,to:4,size:4}]) {
        assert.equal(highlight([n,...notes]).note,n);
    }
});

test('a milestone uses the final level and results take priority over a reward', () => {
    const gained = [{kind:'level',level:2},{kind:'level',level:3},{kind:'xp'}];
    assert.equal(highlight(gained).note.level,3);
    assert.equal(highlight([...gained,{kind:'enc_result'}]).note.kind,'enc_result');
});

test('encounter journal entry includes the visible outcome without private data', () => {
    const enc = {kind:'combat',variant:'chase',role:'chaser',status:'won',round:4,
        title_ru:'Погоня в порту',result:{xp:3},options:[{en:'private option'}],intent:{who:'private NPC'}};
    assert.deepEqual(encounterResult(enc),{text:'Догнал',sub:'Погоня в порту · +3 опыта',tone:'gold',details:['Раундов · 4']});
    assert.equal(encounterResult({...enc,status:'lost'}).tone,'bad');
    const end = encounterResult({kind:'nsfw',variant:'duet',status:'ended',round:2,found:[{tag:'unknown'}],result:{stars:1,rel:{trust:3}}});
    assert.equal(end.tone,'info');
    assert.ok(end.details.includes('Доверие +3'));
    assert.ok(!JSON.stringify(end).includes('undefined'));
});
