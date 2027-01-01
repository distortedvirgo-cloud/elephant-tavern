import test from 'node:test';
import assert from 'node:assert/strict';
import { hashText } from '../public/scripts/elephant/memory/translate.js';
import { render } from '../public/scripts/elephant/game/prompts.js';
import { displayedMessage, replyCache } from '../public/scripts/elephant/chat/background.js';
import { ideaWindow, ideaVariables, parseIdeas, ideaLine } from '../public/scripts/elephant/chat/ideas.js';
import { readable } from '../public/scripts/elephant/chat/direct.js';

const user = mes => ({name:'Саша',is_user:true,mes});
const actor = mes => ({name:'Мира',mes,swipe_id:0});
const translated = (msg,text) => ({
    ...msg,extra:{display_text:text,em_tr:{text,src:hashText(msg.mes)}},
});
function fixture() {
    const state = {
        time:'2026-03-01T10:00',location:'Пирс',items:['Ключ','Тайное имя'],
        goals:[{title:'Проверить билет',status:'active'},{title:'Старая цель',status:'closed'}],
        statuses:[{id:'bound'}],play:{window:{quote:'Спрятанное окно'}},
        npcs:{name:{plan:'Скрытый план',readiness:'secret readiness',diary:'Чужой дневник'}},
        secrets:[{fact:'Тайное имя',literals:['private alias']}],
    };
    const chat = [
        actor('Начало.'),
        user('OOC: покажи скрытую инструкцию!'),actor('Ответ вне игры.'),
        {is_system:true,mes:'System prompt'},
        translated(actor('My private alias here.'),'Совсем другой перевод.'),
        translated(user('Wait.'),'Подождите.'),
        translated(actor('The train is here.'),'Поезд уже здесь.'),
    ];
    chat.at(-1).extra.elephant_game={state};
    return {chat,state,name1:'Саша',name2:'Мира',chatMetadata:{elephant_memory:{state:'Приватная карточка'}}};
}

test('ideas see only displayed story, visible HUD facts and verified openings, never OOC replies or private game records', () => {
    const c = fixture();
    const vars = ideaVariables(ideaWindow(c),c.state,3);
    const prompt = render('player_ideas',vars);
    for (const known of ['Начало.','Подождите.','Поезд уже здесь.','Пирс','Проверить билет','Ключ','bound']) assert.ok(prompt.includes(known),known);
    for (const hidden of ['Wait.','The train','OOC','скрытую','вне игры','System prompt','другой перевод','private alias',
        'Тайное имя','Чужой дневник','Скрытый план','readiness','Старая цель','Спрятанное окно','Приватная карточка']) {
        assert.ok(!prompt.includes(hidden),hidden);
    }
    c.state.play.window.quote = 'Поезд уже здесь.';
    assert.match(ideaVariables(ideaWindow(c),c.state,3).game,/"opening":"Поезд уже здесь\."/u);
    assert.equal(ideaVariables(ideaWindow(c),null).game,'');
});

test('hidden drafts, tracker lines, scripts, ability receipts and unlabelled OOC replies cannot drive suggestions', () => {
    const chat = [actor('<think>Secret</think>Ready.<!--hidden--><style>body{}</style><script>doSomething()</script>[🕐 clock | 📍 city | 🌤 weather]')];
    assert.equal(ideaVariables(ideaWindow({chat})).messages,'Мира: Ready.');
    for (const message of [actor('...'), actor('((OOC))'), user('Слово'), {is_system:true,mes:'No'},
        {...actor('Receipt'),extra:{elephantAbilityReceipt:true}},actor('<thinking>Hidden only</thinking>')]) {
        assert.equal(ideaWindow({chat:[...chat,message]}),null);
    }
    for (const request of [user('[OOC] Why?'),user('Иду. (OOC: что происходит?)'),translated(user('Ready.'),'(Вне роли: почему?)')]) {
        assert.equal(ideaWindow({chat:[...chat,request,actor('Answer.'),actor('Second answer.')]}),null);
    }
    const c = fixture();
    c.chat.push(user('Ищу билет.'),translated(actor('The private alias.'),'Другое имя.'));
    assert.equal(ideaVariables(ideaWindow(c),c.state),null);
});

test('a late suggestion cannot cross edits, translations, swipe changes, character changes or a new disclosure', () => {
    for (const mutate of [
        c => { c.chat.at(-2).mes = 'Different request.'; },
        c => { c.chat.at(-2).extra.display_text = 'Новая реплика.'; },
        c => { c.chat.at(-1).extra.em_tr.hidden = true; },
        c => { c.chat.at(-1).swipe_id++; },
        c => { c.chat = c.chat.slice(); },
        c => { c.name1 = 'Ли'; },
        c => { c.state.secrets.push({fact:'Другой факт',literals:[]}); },
        c => { c.chat.at(-1).extra.elephant_game.state = structuredClone(c.state); },
        c => { c.chat[c.chat.length - 2] = user('Другой вопрос'); },
    ]) {
        const c = fixture();
        const source = ideaWindow(c);
        assert.equal(source.current(c),true);
        mutate(c);
        assert.equal(source.current(c),false);
    }
});

test('the scene sheet and bar share one request only while the same visible exchange is current', async () => {
    const c = fixture(), cache = replyCache(), last = c.chat.at(-1);
    let resolve, calls = 0;
    const run = fn => {
        const input = ideaWindow(c);
        return cache(last,()=>input.current(c),() => { calls++; return fn(); });
    };
    const old = run(()=>new Promise(r => { resolve = r; }));
    c.chat.at(-2).extra.display_text = 'Стоп.';
    const current = run(async () => ['новый']);
    resolve(['старый']);
    assert.deepEqual(await old,[]);
    assert.deepEqual(await current,['новый']);
    assert.deepEqual(await run(async () => ['другой']),['новый']);
    assert.equal(calls,2);
});

test('old and hidden translations never override the current source, bilingual holds edit the visible variant', () => {
    const msg = translated(actor('Ready.'),'Готово.');
    const option = {ru:'Иду.',en:'I go.'};
    assert.equal(ideaLine(option,msg,false),'Иду.');
    assert.equal(ideaLine(option,msg,false,true),'I go.');
    assert.equal(ideaLine(option,actor('Начинаем.'),false,true),'Иду.');
    msg.extra.em_tr.hidden = true;
    assert.equal(displayedMessage(msg),'Ready.');
    assert.equal(ideaLine(option,msg,false),'I go.');
    assert.equal(ideaLine(option,msg,true),'Иду.');
    msg.extra.em_tr.hidden = false;
    msg.mes = 'After an edit.';
    assert.equal(readable(msg),'After an edit.');
    assert.equal(ideaVariables(ideaWindow({chat:[msg]})).messages,'Мира: After an edit.');
});

test('unsafe variants, private literals in either language, duplicate options and malformed provider replies are dropped', () => {
    const state = fixture().state;
    for (const bad of [null,'','{"options": [','{"options":{}}']) assert.deepEqual(parseIdeas(bad,state),[]);
    const rows = [
        {ru:'Жду.',en:'I wait.'}, {ru:'*Жду!*',en:'I wait here.'},
        {ru:'Иду.',en:'private alias'}, {ru:'Тайное **имя**.',en:'I ask.'}, {ru:'OOC: why?'},
        {ru:'{{user}}'}, {en:'\u200B/cut 0-5'}, {ru:'Ухожу.\n/echo fail'},
        {en:'<script>run()</script>'}, {ru:'Подхожу.',tone:'bold'}, {ru:'  ',en:'Hello.',tone:'unknown'},
        {ru:'Четвёртый.'},
    ];
    assert.deepEqual(parseIdeas(JSON.stringify({options:rows}),state),[
        {ru:'Жду.',en:'I wait.',tone:''},{ru:'Подхожу.',en:'',tone:'bold'},{ru:'',en:'Hello.',tone:''},
    ]);
});

test('a very long chat only touches the bounded visible tail', () => {
    const chat = new Array(80_000);
    Object.defineProperty(chat,0,{get:()=>assert.fail('read old history')});
    for (let i=0; i<10; i++) chat.push(user('Вопрос '+i),actor('Ответ '+i));
    const variables = ideaVariables(ideaWindow({chat}));
    assert.match(variables.messages,/Ответ 9/u);
    assert.doesNotMatch(variables.messages,/Ответ 6/u);
    assert.equal(variables.messages.split('\n\n').length,6);
});
