import test from 'node:test';
import assert from 'node:assert/strict';
import { asidePrompt, recentBeats, prosePrompt } from '../public/scripts/elephant/game/portrayal.js';
import { pacePrompt } from '../public/scripts/elephant/game/tempo.js';
import { setOverrides } from '../public/scripts/elephant/game/prompts.js';
import { advanceThreads, nextThread, trimThreadSources } from '../public/scripts/elephant/game/threads.js';
import { hashText } from '../public/scripts/elephant/memory/translate.js';

const row = mes => ({ mes });
const reply = 'На фоне ветра она ещё раз бросила взгляд на часы. «Уже пора?»';
const scene = () => ({ storySteps:1, location:'Док', time:'2027-02-25T01:00' });

test('repetition detector looks at the last four visible narrations, excluding dialogue and OOC', () => {
    const source = [
        row('«Я дрожу. Не смотри».'),
        row('— Я дрожу!'),
        row('<think>She shivered</think>Скоро.'),
        { mes:'OOC: чего он ждёт?', is_user:true },
        row('Ветер дрожит.'),
        { mes:'Дрожит.', is_system:true },
        row('Подождём.'),
    ];
    assert.deepEqual(recentBeats(source),[]);
    const rows = [...source,row(reply),row('Она замерла. ' + reply)];
    const hints = recentBeats(rows);
    assert.deepEqual(hints,['gaze','closing questions','repeated narration']);
    assert.ok(!prosePrompt(hints).includes('ветра'));
    assert.equal(recentBeats(rows,rows.length-1).length,0);
    assert.deepEqual(recentBeats([...rows,...Array(4).fill(row('Тихо.'))]),[]);
    assert.deepEqual(recentBeats([row('A shiver ran down her spine.'),row('Her hands trembled.')]),['trembling']);
});

test('one applicable cue at a time, earlier decisions and danger take precedence over repetition', () => {
    const s = scene();
    const stalled = ['repeated narration'];
    const write = text => pacePrompt(s, text, 'balanced', false, stalled);
    assert.match(write('Дальше.'),/direction: lead/);
    s.tempo = {kind:'choice'};
    assert.match(write('Поднимаю конверт'),/direction: choice/);
    s.tempo.kind = 'tension';
    assert.match(write('Дальше.'),/direction: focus/);
    assert.doesNotMatch(write('Что случилось?'), /elapsed:|meal finished/);
    assert.equal(write('(( объясни это ))'),'');
    assert.equal(write('[OOC] Разберём ход'),'');
    try {
        setOverrides({ pace_master:'custom {{mode}}', clear_prose:'my own' });
        assert.equal(write('Где?'),'custom focus');
        assert.equal(prosePrompt(stalled),'my own');
    } finally { setOverrides({}); }
});

test('local callbacks are spaced, a player lead can recall a distant thread and a scene choice blocks interruption', () => {
    const s = scene();
    const dock = 'На причале остался чужой чемодан.';
    const box = 'На крышке шкатулки виден след ключа.';
    const add = (title, quote) => advanceThreads(s,[{title,quote,phase:'open'}],quote);
    add('Чемодан',dock);
    s.location = 'Гостиная';
    add('Шкатулка',box);
    s.storySteps = 6;
    assert.equal(nextThread(s).title,'Шкатулка');
    assert.equal(nextThread(s,{playerText:'Что в чемодане?'}).title,'Чемодан');
    assert.equal(nextThread(s,{journey:{path:['Гостиная','Док']}}).title,'Чемодан');
    assert.equal(nextThread({...s,play:{window:{}}}),null);
    s.storySteps = 9;
    assert.equal(nextThread(s), null);
    s.tempo = {kind:'arrival'};
    assert.equal(nextThread(s).title,'Шкатулка');
    s.tempo.kind = 'choice';
    assert.equal(nextThread(s),null);
    s.storySteps = 300;
    delete s.tempo;
    assert.equal(nextThread(s),null);
});

test('an edit or swipe rolls back only unsupported thread beats and a secret is never a thread title', () => {
    const s = scene();
    s.secrets = [{fact:'Балкон',literals:['Секрет']}];
    const chat = [row('Ключа на месте не оказалось.'),row('Ключ нашли в столе.')];
    const put = (i,title,phase='open') => advanceThreads(s,[{title,phase,id:s.threads?.[0]?.id,quote:chat[i].mes}],
        chat[i].mes,[i,hashText(chat[i].mes),0]);
    assert.deepEqual(put(0,'Секрет'),[]);
    put(0,'Ключ');
    s.storySteps++;
    put(1,'','close');
    const original = structuredClone(s);
    trimThreadSources(s,chat);
    assert.ok(s.threads[0].closed);
    chat[1].swipe_id = 1;
    trimThreadSources(s,chat);
    assert.equal(s.threads[0].last,1);
    assert.equal(s.threads[0].closed,false);
    chat[0].mes = 'Свет погас.';
    trimThreadSources(s,chat);
    assert.equal(s.threads.length,0);
    assert.equal(original.threads[0].beats.length,2);
});

import { checkpointAt, recentCheckpoints, pathHtml } from '../public/scripts/elephant/game/checkpoints.js';
import { appointmentCue, appointmentMargin, planAction } from '../public/scripts/elephant/game/appointments.js';
import { calendar } from '../public/scripts/elephant/game/interaction.js';
import { hasVisited } from '../public/scripts/elephant/game/place-history.js';

const visit = (location, time, mes='Вы прибыли на место.', notes=[]) =>
    ({mes,extra:{elephant_game:{state:{location,time},notes,replyStamp:hashText(mes)}}});

test('journal derives the current branch, overnight clocks and intermediate stops without mutating messages', () => {
    const initial = {location:'Дом',time:'2027-01-01T23:40'};
    const chat = [
        {...visit('Дом',initial.time),is_user:true},
        visit('Док','2027-01-02T00:10','<!--actor: A-->You reached the pier.'),
        visit('Док','2027-01-02T00:25','A cup of coffee.'),
        visit('Док','2027-01-02T07:25','<think>draft</think>Светает.',[{kind:'time_cut',minutes:420}]),
    ];
    chat[1].extra.elephant_game.state.passage = {from:'Дом',to:'Док',via:['Мост']};
    chat[1].extra.display_text = 'Ты у причала.';
    const saved = structuredClone(chat);
    assert.equal(checkpointAt(chat,0,initial),undefined);
    assert.equal(checkpointAt(chat,2,initial),undefined);
    const stops = recentCheckpoints(chat,initial);
    assert.equal(stops.length,2);
    assert.equal(stops[1].tomorrow,true);
    assert.equal(stops[1].duration,'30 мин');
    assert.equal(stops[0].duration,'7 ч');
    const timeline = pathHtml(stops,t=>t,x=>x);
    assert.match(timeline,/Дом → Мост → Док/);
    assert.match(timeline,/Ты у причала/);
    assert.doesNotMatch(timeline,/draft|think|actor|coffee/);
    assert.deepEqual(chat,saved);
    chat[1].mes='Я передумал.';
    assert.equal(checkpointAt(chat,1,initial),undefined);
    assert.equal(hasVisited(initial,chat,'Мост'),false);
    assert.equal(hasVisited(initial,saved,'мост'),true);
});

test('recent path is bounded, ignores system notices and keeps full dates on New Year', () => {
    const initial = {location:'Дом',time:'2026-12-31T23:35'};
    const chat = Array.from({length:500},(_,i) => visit(i%2 ? 'Дом' : 'Касса','2027-01-01T00:15'));
    chat[499].is_system = true;
    const stops = recentCheckpoints(chat, initial);
    assert.equal(stops.length,20);
    assert.equal(stops[0].index,498);
    assert.equal(checkpointAt(chat,0,initial).duration,'40 мин');
});

test('the visible appointment can be reached or waited for, but never exposes the next private step', () => {
    const s = scene();
    const plan = {known:true,goal:'Невидимая цель',step:'Встретиться',destination:'Мост',dueAt:'2027-02-25T01:20'};
    s.npcs = {a:{name:'Мира',plan},b:{name:'Секрет',plan:{...plan,known:false,dueAt:'2027-02-25T01:03'}}};
    const trip = {path:['Док','Мост'],minutes:15};
    assert.equal(appointmentCue(s,'Оглядываюсь.'),undefined);
    assert.doesNotMatch(appointmentCue(s,'',trip),/Секрет|Невидимая|01:03/);
    assert.match(appointmentMargin(s,trip),/в запасе 5 мин/);
    assert.match(appointmentMargin(s,{...trip,minutes:24}),/4 мин позже/);
    const [event] = calendar(s);
    assert.deepEqual(planAction(s,event),{destination:'Мост'});
    s.location = 'Мост';
    assert.deepEqual(planAction(s,event),{until:'01:20',draft:'Жду до 01:20.'});
    assert.equal(planAction({...s,enc:{}},event),undefined);
    assert.equal(planAction({...s,play:{window:{}}},event),undefined);
    s.npcs.b.plan.known = true;
    assert.equal(planAction(s,event),undefined);
    s.npcs.a.plan.completedAt = s.time;
    s.npcs.b.plan.known = false;
    assert.deepEqual(calendar(s),[]);
    assert.equal(appointmentCue(s,'Жду до утра',trip),undefined);
});

import { reportQueue, watchTurn } from '../public/scripts/elephant/game/turn-report.js';

test('a late report cannot overwrite a swipe, even when the user has already swiped back', async () => {
    const queue = reportQueue();
    const chat = [{is_user:true,mes:'Иду'},row('Вечер.')];
    const m = chat[1];
    const original = queue.begin(chat,1,0);
    assert.ok(original.current());
    assert.equal(queue.begin(chat,1,0),undefined);
    let consumed = false;
    const pending = queue.get(m).then(() => { consumed = true; });
    m.swipe_id = 1;
    const alt = queue.begin(chat,1,0);
    m.swipe_id = 0;
    const latest = queue.begin(chat,1,0);
    original.clear();
    alt.finish();
    alt.clear();
    await Promise.resolve();
    assert.equal(consumed,false);
    assert.equal(original.current(),false);
    assert.equal(alt.current(),false);
    assert.equal(latest.current(),true);
    latest.finish();
    await pending;
    assert.equal(consumed,true);
    latest.clear();
    assert.equal(queue.has(m),false);
    assert.equal(latest.current(),true,'follow-up can complete on same branch');
    chat[0].mes = 'Остаюсь';
    assert.equal(latest.current(),false);
});

test('translation and a later user action keep a pending turn valid, edits or deletion invalidate it', () => {
    const chat = [{mes:'Go',is_user:true},row('On the platform.')];
    const current = watchTurn(chat,1);
    chat[1].extra = {display_text:'На платформе.'};
    chat.push(row('Дальше'));
    assert.equal(current(),true);
    chat[0] = {...chat[0]};
    assert.equal(current(),false);
    const later = watchTurn(chat,2,0);
    chat.splice(1,1);
    assert.equal(later(),false);
});


import { buildPlaces, hasExit } from '../public/scripts/elephant/game/place-history.js';

test('a discarded location does not survive in map reachability or create an adjacent shortcut', () => {
    const initial = {location:'Дом', time:'2027-01-02T10:00'};
    const chat = [visit('Мост','2027-01-02T10:10'),visit('Дом','2027-01-02T10:20')];
    chat[0].mes = 'Остался дома.';
    assert.equal(hasVisited(initial,chat,'Мост'),false);
    assert.equal(hasExit(initial,chat,initial),false);
    chat[1] = visit('Порт','2027-01-02T11:00');
    const atlas = buildPlaces(initial,chat,chat[1].extra.elephant_game.state);
    assert.deepEqual(atlas.nodes.map(n => n.label),['Дом','Порт']);
    assert.equal(atlas.nodes[0].exits.size,0);
    assert.equal(atlas.nodes[1].arrivals.size,0);
    assert.equal(atlas.legTime('0','1'),null);
});

test('an OOC explanation gets the actual roll, never an instruction to narrate or a hidden motive', () => {
    const s = { ...scene(), turn:7,
        npcs:{a:{plan:{step:'secret plan'}}},
        log:[{turn:6, label_ru:'Прыжок', dice:[2,3], total:7, mod:2, dc:6, outcome:'near', fail_en:'secret cost'}] };
    const prompt = asidePrompt(s);
    assert.match(prompt,/Прыжок/);
    assert.match(prompt,/"outcome":"near"/);
    assert.doesNotMatch(prompt,/secret|GAME ENGINE|elapsed:|scene direction/i);
    const input = {is_user:true, mes:'Why?',extra:{display_text:'Вне роли: почему?'}};
    assert.deepEqual(recentBeats([row(reply),input,{is_system:true,mes:'internal'},row(reply)]),[]);
    assert.doesNotMatch(asidePrompt(),/Прыжок|near|undefined/);
});
