import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../public/scripts/elephant/game/engine.js';
import { buildPlaces } from '../public/scripts/elephant/game/place-history.js';
import { placeContext } from '../public/scripts/elephant/game/place-memory.js';
import { quoteReader, trimPlaySources, calendar } from '../public/scripts/elephant/game/interaction.js';
import { waitIntent } from '../public/scripts/elephant/game/transition.js';
import { cutLimit, nextBeat } from '../public/scripts/elephant/game/tempo.js';
import { journeyOptions, playerInput, journeyTo, journeyDraft, plannedJourney, safePassage, journeyContext, journeyEstimate } from '../public/scripts/elephant/game/route-travel.js';
import { hashText } from '../public/scripts/elephant/memory/translate.js';

const at = (location, clock) => E.newState({ location, time:'2026-07-14T' + clock, eroge:false });
const snapshot = state => ({ mes:'', extra:{ elephant_game:{ state } } });
const initial = at('Дом','20:00');
const here = at('Дом','23:45');
const visits = [at('Дом','21:00'), at('Мост','21:10'), at('Мост','22:00'), at('Башня','22:20'), here].map(snapshot);
const atlas = buildPlaces(initial,visits,here);
const trip = journeyTo(atlas,'2');
const pass = (reply,report,opts={}) => E.applyReport(here,report,{ journey:trip, autoPace:true, reply, ...opts }).state;

test('directional timing excludes waiting, predicts tomorrow and never invents a reverse duration', () => {
    assert.equal(journeyTo(atlas,'0'),null);
    assert.deepEqual(trip.path,['Дом','Мост','Башня']);
    assert.deepEqual(trip.legs,[10,20]);
    assert.match(journeyEstimate(here,trip),/30 мин.*00:15 завтра/u);
    const outward = visits.slice(0,4);
    const tower = outward.at(-1).extra.elephant_game.state;
    const oneWay = buildPlaces(initial,outward,tower);
    assert.equal(journeyTo(oneWay,'0'),null);
    const check = journeyTo(oneWay,'1');
    assert.equal(check.explore,true);
    assert.equal(journeyEstimate(tower,check),'');
    assert.equal(safePassage(tower,check),false);
    assert.equal(E.applyReport(tower,{location_ru:'Мост'}, {journey:check, reply:'К мосту можно вернуться, но сейчас проход закрыт.'}).state.location,'Башня');
    assert.equal(E.applyReport(tower,null, {journey:check, reply:'Ты вернулся к Мосту.'}).state.location,'Мост');
});

test('one draft covers the known route and survives translation, but not edits, a different branch or active combat', () => {
    const mes = journeyDraft(trip);
    const msg = { mes, is_user:true };
    const plan = (draft, history=visits, state=here) => plannedJourney(state, initial, [...history,draft,snapshot(at('Порт','23:56'))], history.length);
    assert.match(mes,/«Мост» → «Башня»/u);
    assert.deepEqual(plan(msg),trip);
    const en = 'I follow the familiar route to the Tower via the Bridge.';
    const translated = { mes:en, is_user:true, extra:{em_tr:{src:hashText(en),text:mes}} };
    assert.deepEqual(plan(translated),trip);
    assert.equal(plan({...translated,mes:en+' Then attack.'}),null);
    assert.equal(plan({...msg,is_user:false}),null);
    assert.equal(plan({...msg,mes:mes+' Потом бегу.'}),null);
    assert.equal(plan(msg,[visits[3],visits[4]]),null);
    assert.equal(plan(msg,visits,{...here,enc:{status:'active'}}),null);
    assert.equal(plan(msg,visits,{...here,statuses:[{id:'bound',left:2}]}),null);
    assert.equal(plan({...msg,mes:'Как дела?'},visits,()=>assert.fail('ordinary chat must not snapshot history')),null);
});

test('safe passages skip the judge except when the route has risks or a known earlier deadline', () => {
    assert.equal(safePassage(here,trip),true);
    for (const risk of [
        {clocks:[{kind:'threat',filled:2,size:3}]}, {play:{window:{}}}, {weather:'storm'}, {tempo:{kind:'tension'}},
        {places:[{place:'Мост',name:'Проход',quote:'Проход перекрыт.'}]},
    ]) assert.equal(safePassage({...here,...risk},trip),false);
    const state = {...here,npcs:{a:E.ensureNpc({name:'Ира',plan:{dueAt:'2026-07-14T23:57',known:false}})}};
    assert.equal(safePassage(state,trip),true);
    assert.equal(JSON.parse(journeyContext(state,trip)).stopWithinMinutes,undefined);
    state.npcs.a.plan.known = true;
    assert.equal(JSON.parse(journeyContext(state,trip)).stopWithinMinutes,12);
    assert.equal(safePassage(state,trip),false);
    assert.match(journeyEstimate(state,trip),/событие/u);
    const reply = 'Ты дошёл до Моста. Раздался звонок.';
    const result = E.applyReport(state,{location_ru:'Башня',minutes:30},{journey:trip,reply,elapsed:30,autoPace:true}).state;
    assert.equal(result.location,'Мост');
    assert.equal(result.time,'2026-07-14T23:57');
});

test('narration wins over stale footers and charges only to the actual interruption', () => {
    const interruption = 'Проход дальше перекрыли.';
    const report = { location_ru:'Башня', interruption, minutes:7, npcs:[{name:'Мира',present:true}] };
    const trackerLine = {location:'Башня',time:'2026-07-15T00:15'};
    const reply = 'Ты дошёл до Моста. ' + interruption + ' До Башни ещё час.';
    const result = pass(reply,report,{trackerLine,elapsed:30});
    assert.equal(result.time,'2026-07-14T23:52');
    assert.equal(result.location,'Мост');
    assert.equal(Object.values(result.npcs)[0].meets[0].place,'Мост');
    assert.equal(result.scene,1);
    assert.equal(result.passage,undefined);
    assert.equal(pass(interruption,report,{trackerLine,elapsed:30}).location,'Дом');
    assert.equal(pass('Перед выходом тебя остановил стражник.',{minutes:0,location_ru:'Башня'}).time,'2026-07-14T23:46');
    assert.equal(pass('Ты дошёл до Моста.',null).time,'2026-07-14T23:55');
    assert.equal(pass('На мосту тебя останавливает патруль.',report).location,'Мост');
});

test('a map selection, conversation and a prospective or failed move are not arrival evidence', () => {
    for (const reply of [
        'Ты ещё не дошёл до Башни.', 'Ты собираешься войти в Башню.', 'Вы в пути к Башне.',
        '«Ты дошёл до Башни», — пошутила Мира.', '— Ты добрался до Башни?',
        'Мира дошла до Башни.', 'Ты дома. Мира в Башне.', 'Если решишься, ты уже в Башне.', 'В Башне тебя ждёт Мира.',
        'Ты стоишь перед схемой Башни.', 'Ты вышел из дома и увидел Башню.',
        'You are still on your way to the Tower.', 'You could reach the Tower.', 'You are not at the Tower.',
        'You are heading to the Tower.', 'Mira reaches the Tower.', 'You are a mile from the Tower.',
        '[ 🕐 March 12, 2026. 11:40 PM | 📍 Башня | 🌤 Rain ]',
    ]) {
        const result = pass(reply,{location_ru:'Башня',scene_changed:true,journey:{at:'Башня',quote:reply}});
        assert.equal(result.location,'Дом',reply);
        assert.equal(result.scene,0,reply);
    }
});

test('route evidence works without the tracker and across languages, and does not create shortcuts', () => {
    for (const reply of ['Вы вошли в Башню.', 'Ты уже в Башне.', 'Ты добрался до Башни.', 'Шото добрался до Башни.']) {
        const s = pass(reply,null,{userName:'Шото'});
        assert.equal(s.location,'Башня',reply);
        assert.equal(s.time,'2026-07-15T00:15',reply);
        assert.deepEqual(s.passage,{from:'Дом',via:['Мост'],to:'Башня'});
        assert.equal(s.tempo.kind,'arrival');
    }
    const en = 'You reach the Tower.';
    assert.equal(pass(en,{journey:{at:'Башня',quote:en},minutes:0}).location,'Башня');
    assert.equal(pass(en,{journey:{at:'Башня',quote:'You enter the old gate.'}}).location,'Дом');
    const result = pass('Через 18 минут ты добрался до Башни.',{minutes:22},{elapsed:30});
    assert.equal(result.time,'2026-07-15T00:03');
    const arrived = [...visits,snapshot(result),snapshot(result)];
    const map = buildPlaces(initial,arrived,result);
    assert.deepEqual([...map.nodes[0].exits],['1']);
    assert.equal(map.nodes[1].visits,2);
    assert.equal(map.nodes[2].visits,2);
    assert.equal(map.legTime('0','1'),10);
    assert.equal(map.legTime('1','2'),20);
    const next = E.applyReport(result,null).state;
    assert.equal(next.passage,undefined);
    assert.deepEqual(journeyTo(buildPlaces(initial,visits,here),'2'),trip);
});

test('the destination gets local evidence and an unrelated mention stays local', () => {
    const state = {...here,places:[
        {place:'Мост',name:'Перила',quote:'Перила починили.'},
        {place:'Башня',name:'Часы',quote:'Часы остановились.'},
    ]};
    assert.deepEqual(JSON.parse(placeContext(state,journeyDraft(trip),trip)),['Башня','Часы остановились.']);
    assert.equal(placeContext(state,'Расскажи мне про Мост.'),'');
    const prompt = journey => E.extractorPrompt({state, user:'Герой', char:'Мира', userText:'Иду.',reply:'Вечереет.',journey});
    assert.match(prompt(trip),/"path":\["Дом","Мост","Башня"\]/u);
    assert.doesNotMatch(prompt(null),/pastMinutes/u);
});

test('ordinary movement canonicalizes locations and protects against bad or interrupted reports', () => {
    assert.equal(E.applyReport(here,{location_ru:'дом'}).state.location,'Дом');
    assert.equal(E.applyReport(here,{location_ru:{name:'Мост'}}).state.location,'Дом');
    assert.equal(E.applyReport(here,{location_ru:'Башня'},{reply:'«Ты в Башне?»'}).state.location,'Дом');
    assert.equal(E.applyReport(here,{location_ru:'Башня'},{reply:'Мира добралась до Башни.'}).state.location,'Дом');
    assert.equal(E.applyReport(here,{location_ru:'Башня'},{reply:'Ты ещё не добрался до Башни.'}).state.location,'Дом');
    const s = E.applyReport(here,{location_ru:'Мост'},{reply:'Ты дошёл до Моста.',trackerLine:{location:'Дом'}}).state;
    assert.equal(s.location,'Мост');
});

test('a later cut uses the final dated footer and does not invent sunshine indoors', () => {
    const opening = '[ 🕐 July 14, 2026. 11:45 PM | 📍 Дом | 🌤 Clear ]';
    const footer = '[ 🕐 2026-07-15 00:11 | 📍 Башня | 🌤 Snowstorm ]';
    const trackerLine = E.parseTrackerLine(opening + '\nТы вошёл в Башню.\n' + footer);
    assert.equal(trackerLine.time,'2026-07-15T00:11');
    assert.equal(trackerLine.weather,'blizzard');
    const arrived = pass('Ты вошёл в Башню.',null,{trackerLine});
    assert.equal(arrived.weather,'blizzard');
    assert.equal(arrived.time,trackerLine.time);
    const inside = E.parseTrackerLine(footer.replace('Snowstorm','Indoors'));
    assert.equal(E.applyReport(arrived,null,{trackerLine:inside}).state.weather,'blizzard');
    assert.equal(E.applyReport(arrived,null,{reply:'— Метель стихла, наверное.'}).state.weather,'blizzard');
    assert.equal(E.applyReport(arrived,null,{reply:'Метель стихла.'}).state.weather,'clear');
    assert.equal(E.parseTrackerLine(opening.replace('11:45 PM','24:45 PM')).time,undefined);
});

test('a long route stays bounded in the draft and prompts while the actual mid-route stop is recoverable', () => {
    const state = at('Платформа 0','01:00');
    const history = Array.from({length:500},(_,index) => snapshot({
        location:'Платформа ' + (index + 1), time:E.advanceTime(state.time,(index+1)*2),
    }));
    const start = {...state,time:E.advanceTime(state.time,1002)};
    history.push(snapshot(start));
    const long = journeyTo(buildPlaces(state,history,start),'500');
    const mes = journeyDraft(long);
    assert.ok(mes.length < 200);
    assert.equal(long.path.length,501);
    assert.equal(long.minutes,1000);
    assert.deepEqual(plannedJourney(start,state,[...history,{is_user:true,mes}],history.length),long);
    start.npcs.a = E.ensureNpc({name:'Лея',plan:{dueAt:E.advanceTime(start.time,501),known:true}});
    const context = journeyContext(start,long);
    assert.ok(context.length < 400);
    assert.deepEqual(JSON.parse(context).estimatedLegAtLimit,['Платформа 250','Платформа 251']);
    const result = E.applyReport(start,null,{journey:long,reply:'Ты на платформе 250.',elapsed:1000,autoPace:true}).state;
    assert.equal(result.location,'Платформа 250');
    assert.equal(result.passage.via.length,249);
    assert.equal(result.time,E.advanceTime(start.time,500));
    const after = buildPlaces(state,[...history,snapshot(result)],result);
    assert.deepEqual([...after.nodes[0].exits],['1']);
    assert.equal(after.nodes[249].visits,2);
    assert.equal(after.nodes[251].visits,1);
});

test('route facts use only public, unexpired observations on the selected path', () => {
    const state = {
        ...here, secrets:[{fact:'Резервный выход перекрыт',literals:['Резервный']}],
        places:[
            {place:'Порт',name:'Яхта',quote:'Яхта под охраной.'},
            {place:'Мост',name:'Пост',quote:'Пост под охраной.',until:Date.parse(here.time+'Z')},
            {place:'Башня',name:'Выход',quote:'Резервный выход перекрыт.'},
        ],
    };
    assert.equal(safePassage(state,trip),true);
    assert.equal(JSON.parse(journeyContext(state,trip)).lastSeen,undefined);
    state.places.push({place:'Башня',name:'Ворота',quote:'Ворота заперты.'},{place:'Мост',name:'Проход',quote:'Проход перекрыт.'});
    assert.equal(safePassage(state,trip),false);
    assert.deepEqual(JSON.parse(journeyContext(state,trip)).lastSeen,[['Мост','Проход перекрыт.'],['Башня','Ворота заперты.']]);
});

test('editing a reply removes that edge, and rest does not train a long travel estimate', () => {
    const edge = snapshot(at('Мост','21:00'));
    const record = edge.extra.elephant_game;
    record.replyStamp = hashText('Ты на мосту.');
    edge.mes = 'Всё ещё дома.';
    const atlas = () => buildPlaces(initial,[edge],record.state);
    assert.deepEqual([...atlas().nodes[0].exits],[]);
    edge.mes = 'Ты на мосту.';
    assert.equal(atlas().legTime('0','1'),60);
    record.notes = [{kind:'stress',why:'Отдых',delta:-1}];
    assert.deepEqual([...atlas().nodes[0].exits],['1']);
    assert.equal(atlas().legTime('0','1'),null);
});

test('multi-leg times, indirect arrival and an unexpected stop agree with the narrated journey', () => {
    assert.equal(pass('Ты дошёл до Моста и вошёл в Башню.',null).location,'Башня');
    assert.equal(pass('Ты дошёл до Моста и Мира вошла в Башню.',null).location,'Мост');
    const reply = 'Через 7 минут ты дошёл до Моста. Спустя ещё 13 минут ты вошёл в Башню.';
    assert.equal(pass(reply,null).time,'2026-07-15T00:05');
    assert.equal(pass('Через полчаса ты на месте.',null).location,'Башня');
    const en = 'At the Tower the guard takes your ticket.';
    assert.equal(pass(en,{journey:{at:'Башня',quote:'[2] ' + en}}).location,'Башня');
    assert.equal(pass(en,{journey:{at:'Башня',quote:'[2] A guard waves.'}}).location,'Дом');
    const interruption = 'Ты стоишь у Заставы.';
    const s = pass('Ты доехал до Моста. ' + interruption, {
        journey:{at:'Застава',quote:interruption}, minutes:13, interruption:'[2] ' + interruption,
    },{elapsed:60});
    assert.equal(s.location,'Застава');
    assert.equal(s.time,'2026-07-14T23:58');
    assert.deepEqual(s.passage.via,['Мост']);
    const map = buildPlaces(initial,[...visits,snapshot(s)],s);
    assert.deepEqual([...map.nodes[3].arrivals],['1']);
});


test('unambiguous arrival time is never shortened to meet an earlier appointment', () => {
    const s = at('Дом','10:00');
    s.npcs.a = E.ensureNpc({ name:'Ира', plan:{ known:true, destination:'Мост', dueAt:'2026-07-14T10:12' } });
    const run = minutes => E.applyReport(s,{minutes:30,location_ru:'Башня',npcs:[]},
        {journey:trip,reply:'Через ' + minutes + ' минут ты вошёл в Башню.',autoPace:true,elapsed:30}).state;
    assert.equal(run(30).location,'Башня');
    assert.equal(run(30).time,'2026-07-14T10:30');
    assert.equal(run(30).npcs.a.plan.completedAt,'2026-07-14T10:12');
    assert.equal(run(8).time,'2026-07-14T10:08');
});

test('turn-long sleep cannot backdate a trip and its follow-up or reveal a premature notice', () => {
    const s = at('Дом','10:00');
    s.npcs.a = E.ensureNpc({name:'Ира',present:false,plan:{
        goal:'Донести',step:'Выйти',destination:'Мост',dueAt:'2026-07-14T10:05',known:false,leaves:true,
        next:{step:'Оставить письмо',delay:10,destination:'Порт',known:false,notice:'Письмо лежит в порту',noticePlace:'Порт'},
    }});
    E.status.add(s.npcs.a,'asleep',{left:1});
    const result = E.applyReport(s,{minutes:60,npcs:[]},{autoPace:true,reply:'Ты занимаешься своими делами час.'}).state;
    assert.equal(result.npcs.a.plan.dueAt,'2026-07-14T11:10');
    assert.equal(result.npcs.a.planNotices?.length || 0,0);
    const later = E.applyReport(result,{minutes:10,npcs:[]}).state;
    assert.equal(later.npcs.a.planNotices[0].at,'2026-07-14T11:10');
    const evidence = 'Ира добралась до моста.';
    const same = E.applyReport(s,{minutes:2,npcs:[{name:'Ира',plan:{op:'advance',evidence}}]}, {reply:evidence}).state;
    assert.equal(same.npcs.a.plan.step,'Выйти');
});

test('a change of location cannot transfer every bystander to the new room without a roster', () => {
    const s = at('Дом','10:00');
    s.npcs.a = E.ensureNpc({ name:'Ира', present:true, trust:27 });
    assert.equal(E.applyReport(s,null,{reply:'Тихо.'}).state.npcs.a.present,true);
    const moved = E.applyReport(s,null,{journey:trip,reply:'Ты дошёл до Моста.'}).state;
    assert.equal(moved.npcs.a.present,false);
    assert.equal(moved.npcs.a.trust,27);
    const withFriend = E.applyReport(s,{npcs:[{name:'Ира',present:true}]},
        {journey:trip,reply:'Ты дошёл до Моста. Ира рядом.'}).state;
    assert.equal(withFriend.npcs.a.present,true);
});

test('movement with a decision or a threat lands on that beat even after a cut', () => {
    for (const kind of ['choice','tension']) {
        assert.deepEqual(nextBeat(here,{scene_changed:true,scene_beat:kind},60),{kind,idle:0});
    }
    assert.equal(nextBeat(here,{scene_beat:'routine'},50).kind,'arrival');
});

test('the intended clock survives outgoing translation and accepts twelve-hour time as evidence', () => {
    const s = at('Дом','10:00');
    const run = (playerText,reply,clockText) => E.applyReport(s,null,{playerText,reply,clockText,autoPace:true}).state.time;
    const message = { is_user:true, mes:'I wait until evening.' };
    message.extra = {em_tr:{text:'Жду до 19:00.',src:hashText(message.mes)}};
    assert.equal(run(message.mes,'It was 7:00 PM.',playerInput(message)),'2026-07-14T19:00');
    message.mes = 'I changed my mind.';
    assert.equal(playerInput(message),message.mes);
    for (const [intent,evidence,expected] of [
        ['7 pm','7:00 P.M.','2026-07-14T19:00'],
        ['12 am','12:00 AM','2026-07-15T00:00'],
        ['12:45 p.m.','12:45 PM','2026-07-14T12:45'],
        ['noon','12:00 AM','2026-07-14T10:05'],
    ]) assert.equal(run('I wait until ' + intent,'It was ' + evidence + '.'),expected);
    for (const wrong of ['14 pm','3:99 am','0 AM','12:15 PZ']) assert.equal(waitIntent('I wait until '+wrong,s.time),null);
    assert.equal(run('Жду до 19:00.','Если на часах 19:00, поезд скоро придёт.'),'2026-07-14T10:05');
});

test('false sleep cognates, quotes, intentions and an exhausted witness cannot replenish energy', () => {
    const s = at('Пост','10:00');
    E.strain(s,6);
    for (const reply of [
        'Ты спалил письмо.', 'Ты не отдохнул за всю ночь.', '«Ты спал 2 часа», — сказала она.',
        'Наступило утро. Ты так и не сомкнул глаз.', 'Ты собираешься спать 2 часа.',
        '— Ты спал два часа?', 'Если ты спал два часа, то зачем тебе кофе?',
        'Шото спал 2 часа, пока ты дежурил у двери.', 'Mara slept while you kept watch.',
    ]) {
        const {state} = E.applyReport(s,{minutes:120,rest:{kind:'sleep',minutes:120,quote:reply}},
            {userName:'Саша',reply,playerText:'Ложусь спать.',autoPace:true});
        assert.equal(E.energyOf(state),0,reply);
    }
    const quote = 'Саша проспал почти час.';
    const result = E.applyReport(s,{minutes:60,rest:{kind:'sleep',minutes:50,quote}},
        {userName:'Саша',reply:quote,autoPace:true});
    assert.equal(E.energyOf(result.state),1);
    assert.equal(result.state.restMinutes,40);
});

test('a later public meeting leaves a short journey clear, a secret one never affects map or narrator', () => {
    const s = {...here,npcs:{a:E.ensureNpc({name:'Ира',plan:{dueAt:'2026-07-15T00:16',step:'Забрать письмо',known:true}})}};
    assert.equal(safePassage(s,trip),true);
    s.npcs.a.plan.dueAt = '2026-07-14T23:57';
    assert.equal(safePassage(s,trip),false);
    s.secrets = [{fact:'Ира ищет письмо.',literals:['письмо']}];
    assert.deepEqual(calendar(s),[]);
    assert.equal(cutLimit(s),1440);
    assert.doesNotMatch(journeyEstimate(s,trip),/событие/u);
    assert.equal(JSON.parse(journeyContext(s,trip)).stopWithinMinutes,undefined);
});

test('the displayed clue uses only visible, unchanged translations and falls back without mutating evidence', () => {
    const quote = 'The gate is locked.';
    const text = 'Ворота заперты.';
    const msg = { mes:quote,extra:{display_text:text,em_tr:{src:hashText(quote),text}} };
    const source = [0,hashText(quote),0];
    const clue = {quote,source};
    const s = {...here,play:{news:[clue],props:[clue]}};
    const chat = [msg];
    assert.equal(quoteReader(s,chat)(quote,source),text);
    assert.equal(clue.quote,quote);
    delete msg.extra.display_text;
    assert.equal(quoteReader(s,chat)(quote,source),quote);
    msg.extra.display_text = text;
    s.secrets = [{fact:'Вход',literals:['заперты']}];
    assert.equal(quoteReader(s,chat)(quote,source),quote);
    s.secrets = [{fact:'Gate code',literals:['locked']}];
    assert.equal(quoteReader(s,chat)(quote,source),'Скрытая деталь');
    trimPlaySources(s,chat);
    assert.equal(s.play.props.length,1);
    msg.swipe_id = 1;
    trimPlaySources(s,chat);
    assert.deepEqual(s.play,{news:[],props:[]});
    s.play.source = source;
    msg.swipe_id = 0;
    msg.mes = 'New';
    trimPlaySources(s,chat);
    assert.equal(s.play,undefined);
});


test('only an observed intermediate roadblock can offer a directed bypass, with its own time and travel evidence', () => {
    const start = at('Площадь','16:00');
    const history = [['Мост','16:14'],['Порт','16:24'],['Площадь','16:25'],['Рынок','16:42'],['Порт','16:59'],['Площадь','17:00']].map(([p,t]) => snapshot(at(p,t)));
    const s = at('Площадь','18:30');
    const atlas = buildPlaces(start,history,s);
    const observation = {name:'Мост',place:'Мост',quote:'Мост перекрыт до утра.'};
    s.places = [observation];
    const variants = journeyOptions(s,atlas,'2');
    assert.equal(variants.length,2);
    const [main,bypass] = variants;
    assert.equal(main.warning,observation);
    assert.deepEqual(main.trip.path,['Площадь','Мост','Порт']);
    assert.deepEqual(bypass.trip.path,['Площадь','Рынок','Порт']);
    assert.equal(main.trip.minutes,24);
    assert.equal(bypass.trip.minutes,34);
    assert.equal(safePassage(s,main.trip),false);
    assert.equal(safePassage(s,bypass.trip),true);
    const msg = {is_user:true,mes:journeyDraft(bypass.trip)};
    assert.deepEqual(plannedJourney(s,start,[...history,msg],history.length),bypass.trip);
    const stopped = E.applyReport(s,{location_ru:'Порт'}, {journey:bypass.trip,reply:'Ты дошёл до Рынка.'}).state;
    assert.equal(stopped.location,'Рынок');
    assert.equal(stopped.time,'2026-07-14T18:47');
    for (const change of [
        {place:'Площадь'}, {place:'Порт'}, {shop:'closed',quote:'Market closed.'},
        {quote:'Почтовый ящик заперт.'}, {quote:'Мост больше не перекрыт.'},
        {quote:'The gate was unlocked.'}, {until:Date.parse('2026-07-14T18:29Z')},
    ]) {
        s.places = [{...observation,...change}];
        assert.equal(journeyOptions(s,atlas,'2').length,1,JSON.stringify(change));
        assert.equal(plannedJourney(s,start,[...history,msg],history.length),null);
    }
    s.places = [observation];
    s.secrets = [{fact:'Закрытие',literals:['перекрыт']}];
    assert.equal(journeyOptions(s,atlas,'2').length,1);
    delete s.secrets;
    const oneWay = buildPlaces(start,history.slice(0,3),s);
    assert.equal(journeyOptions(s,oneWay,'2').length,1);
    assert.equal(journeyOptions(s,oneWay,'2')[0].warning,observation);
});


test('decorated words and missing legacy lists cannot reveal the translation of a private line', () => {
    const quote = 'The **gate** is locked.';
    const text = 'Ворота заперты.';
    const msg = { mes:quote,extra:{display_text:text,em_tr:{src:hashText(quote),text}} };
    const source = [0,hashText(quote),0];
    const s = {...here,secrets:[{fact:'The gate is locked'}]};
    assert.equal(quoteReader(s,[msg])(quote,source),'Скрытая деталь');
    assert.equal(quoteReader(s,[])('The <i>gate</i> is locked.'),'Скрытая деталь');
    s.npcs = {a:{name:'A',plan:{known:true,step:quote,dueAt:'2026-07-14T23:59'}}};
    assert.deepEqual(calendar(s),[]);
});


test('a witnessed ride can finish with the vehicle as subject, but boarding intent or another passenger cannot travel for us', () => {
    const s = at('Причал','18:58');
    const ride = (playerText,reply,location='Бухта') => E.applyReport(s,{location_ru:location,minutes:662},
        {reply,playerText,autoPace:true}).state.location;
    const departure = 'Беру письмо и поднимаюсь на борт. Сплю до рассвета.';
    const dawn = 'Ты проспал всю ночь. На рассвете катер вошёл в бухту.';
    assert.equal(ride(departure,dawn),'Бухта');
    assert.equal(ride('I board the train.','The train pulled into the terminal.','Terminal'),'Terminal');
    assert.equal(ride('Отдыхаю.','Ты проснулся на борту. Катер вошёл в бухту.'),'Бухта');
    for (const [action,line] of [
        ['Остаюсь на причале.',dawn],
        ['Ничего не делаю.','Ты спал в отеле. Катер вошёл в бухту.'],
        ['Смотрю с берега.','Если ты сел на катер, у тебя есть билет. Катер вошёл в бухту.'],
        ['Хочу подняться на борт.',dawn],
        [departure,'Тебя не пустили на катер. Катер вошёл в бухту.'],
        [departure,'Катер вошёл в бухту без тебя.'],
        [departure,'Если катер вошёл в бухту, мы успеем.'],
        ['Сажусь в автобус.','Катер вошёл в бухту.'],
        [departure,'Ты остался на причале. Катер вошёл в бухту.'],
        ['Смотрю на воду.','Мира поднялась на борт. Катер вошёл в бухту.'],
    ]) assert.equal(ride(action,line),'Причал',action+' '+line);
});
