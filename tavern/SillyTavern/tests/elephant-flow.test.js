import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../public/scripts/elephant/game/engine.js';
import { bypass, needsCard, nextPuzzle, puzzleAllowed, worthRefereeing } from '../public/scripts/elephant/game/flow.js';
import { approaches, commitTask, relevantMemory, resolveTask, scenePlay } from '../public/scripts/elephant/game/interaction.js';

const fresh = () => E.ensureState(E.newState({ location:'Галерея' }));
const task = { kind:'terminal', title:'Ввести сигнал', quote:'Загорелись лампы.', steps:['Волна','Луч','Искра'] };

test('ten everyday lines need no referee, with or without roleplay punctuation', () => {
    const s = fresh();
    for (const text of ['Я рад тебя видеть.', '«Я рад тебя видеть.»', '*Я ставлю чашку на стол.*', 'Как дела?', 'Сажусь рядом.',
        'Я киваю.', '«Тихо здесь.»', '*Улыбаюсь*', 'Спасибо!', 'I sip my tea.']) {
        assert.equal(worthRefereeing(text, s), false, text);
    }
});

test('quiet punctuation never exempts a risky move, unknown action or active threat', () => {
    const s = fresh();
    for (const text of ['«Я обману их.»', 'Может, взломаю замок?', 'Прыгаю с крыши.', 'I try to hide.', 'Киваю, затем режу трос.', '*Подменяю пропуск*']) {
        assert.equal(worthRefereeing(text, s), true, text);
    }
    s.clocks = [{ kind:'threat', filled:1, size:4 }];
    assert.equal(worthRefereeing('Сажусь рядом.', s), true);
    assert.equal(worthRefereeing('OOC: я пытаюсь разобраться', s), false);
    s.clocks[0].filled = 4;
    assert.equal(worthRefereeing('Сажусь рядом.', s), false);
    s.enc = { status:'active' };
    assert.equal(worthRefereeing('Сажусь рядом.', s), true);
});

test('default, manual and automatic check modes preserve consequential decisions', () => {
    const settings = {checkCard:true};
    const safe = {position:'controlled', threat:''};
    assert.equal(needsCard(settings, safe), false);
    for (const risk of [{threat:'Охрана'}, {harm:1}, {cost:1}, {position:'desperate'}, {position:'risky'}]) {
        assert.equal(needsCard(settings, {...safe,...risk}), true);
    }
    assert.equal(needsCard({...settings,manualChecks:true},safe),true);
    assert.equal(needsCard({checkCard:false,manualChecks:true},{position:'risky'}),false);
});

test('an optional pattern can use a real skill roll without spending items or energy', () => {
    const s = fresh();
    assert.equal(bypass({...task,kind:'cards'}),null);
    for (const kind of ['ritual','mix','terminal']) {
        const {draft,verdict} = bypass({...task,kind});
        assert.ok(draft.includes(task.title));
        assert.equal(verdict.skill,kind === 'ritual' ? 'resolve' : 'lore');
        const result = E.resolveCheck(s,verdict,{dice:[2,4]});
        assert.equal(result.state.stress,s.stress);
        assert.deepEqual(result.state.items,s.items);
        assert.ok(result.record.outcome);
    }
});

test('similar tasks share a cooldown and repeated ignored offers back off per branch', () => {
    const s = fresh();
    s.turn = 1;
    scenePlay(s,{play:{task}},task.quote);
    const branch = structuredClone(s);
    s.turn++;
    scenePlay(s,{play:{task}},task.quote);
    assert.equal(s.play.task,undefined);
    assert.equal(s.play.pacing.missed,1);
    assert.equal(puzzleAllowed(s.play.pacing,'room',7),true);
    assert.equal(puzzleAllowed(s.play.pacing,'mix',7),false);
    assert.equal(puzzleAllowed(s.play.pacing,'ritual',12),true);
    const next = nextPuzzle({...s.play,task,turn:12},13);
    assert.equal(next.after,20);
    assert.equal(nextPuzzle({...s.play,task,turn:12,used:true},13).after,16);
    assert.equal(branch.play.task.title,task.title);
    assert.equal(nextPuzzle(branch.play,branch.turn),branch.play.pacing);
});

test('a topic requires one present speaker, evidence, unique wording and no private facts', () => {
    const s = fresh();
    const ann = s.npcs.ann = {name:'Анна',present:true};
    s.npcs.lev = {name:'Лев',present:true};
    s.secrets = [{fact:'Секретный код',literals:['0011']}];
    const quote = 'Анна прикрыла конверт.';
    const topic = {who:'Анна',quote,line:'«Анна, тебе оставить конверт?»'};
    const topics = [topic,topic,{...topic,who:'Лев'}, {...topic,quote:'В комнате тихо.',line:'Спрашиваю о ключе.'},
        {...topic,line:'Код 0011?'},{...topic,line:'/send hi'}];
    scenePlay(s,{play:{topics}},quote);
    assert.deepEqual(approaches(ann,s.play),[[topic.line,topic.line]]);
    assert.deepEqual(approaches(s.npcs.lev,s.play),[]);
    ann.court = {pause:true};
    scenePlay(s,{play:{topics}},quote);
    assert.equal(approaches(ann,s.play)[0][0],'Сменить тему');
    assert.equal(s.play.topics?.length || 0,0);
});

test('memory shortcut only surfaces a related memory', () => {
    const rows = ['Она ждала на вокзале.', 'Она вернула конверт.'];
    assert.equal(relevantMemory(rows,'Как быть с конвертом?'),rows[1]);
    assert.equal(relevantMemory(rows,'Где мой ключ?'),'');
});

test('one-tap cards draw once on exact send without inventing a stake', () => {
    const s = fresh();
    const cards = {...task,kind:'cards',title:'Карты'};
    scenePlay(s,{play:{task:cards}},task.quote);
    const move = resolveTask(cards,[1]);
    assert.equal(resolveTask(cards,[]),null);
    assert.doesNotMatch(move.draft,/риск/);
    s.play.order = [1];
    let calls = 0;
    const random = () => calls++ ? 0 : 0.99;
    assert.equal(commitTask(s,move.draft + ' правка',random),false);
    assert.equal(calls,0);
    assert.equal(commitTask(s,move.draft,random),true);
    assert.equal('risk' in s.play.result,false);
    assert.equal(s.play.result.outcome,'win');
    assert.equal(commitTask(s,move.draft,random),false);
    assert.equal(calls,2);
});
