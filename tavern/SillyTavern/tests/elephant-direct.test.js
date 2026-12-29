import test from 'node:test';
import assert from 'node:assert/strict';
import { compareLine, materials, observable, pinQuote, publicPair, readable, savedQuote, sentenceAt, showLine } from '../public/scripts/elephant/chat/direct.js';
import { watchMessages } from '../public/scripts/elephant/chat/background.js';

function fixture() {
    return {
        items:['Серебряный ключ','Свеча'],
        npcs:{ li:{ name:'Ли', present:true }, anna:{name:'Анна',present:false} },
        play:{ tell:'На пороге воск', props:[{quote:'Ключ в кармане Ли'}, {quote:'Письмо на столе'}],
            news:[{quote:'Дверь уже открыта'}, {quote:'Скрытая строка'}] },
        secrets:[{fact:'Ключ в кармане Ли',literals:['Потайная комната']}],
    };
}

test('a press targets the actual sentence including punctuation, even in long paragraphs', () => {
    const text = '«Домой?» Ли остановился... Вдали блеснул огонь!';
    assert.equal(sentenceAt(text,3),'«Домой?»');
    assert.equal(sentenceAt(text,text.indexOf('остановился')),'Ли остановился...');
    assert.equal(sentenceAt(text,text.length),'Вдали блеснул огонь!');
    const long = 'Перед ним '.repeat(60) + 'маркер' + ' за ним'.repeat(150);
    const selected = sentenceAt(long,long.indexOf('маркер'));
    assert.ok(selected.includes('маркер') && selected.length <= 240 && long.includes(selected));
});

test('quoting uses the displayed line only, with no OOC, hidden drafts, secrets, macros or trackers', () => {
    const state = fixture();
    const msg = {mes:'<think>Догадка</think>Он <b>ушёл</b>. Ключ в кармане Ли. Потайная комната.'};
    assert.equal(observable(state,msg,'Он ушёл.'),'Он ушёл.');
    for (const hidden of ['Догадка','Ключ в кармане Ли','Потайная комната','Текст изменён']) {
        assert.equal(observable(state,msg,hidden),'');
    }
    for (const line of ['{{user}}','/send something','<command>','{"secret":"value"}']) assert.equal(observable(state,{mes:line},line),'');
    msg.extra = { display_text:'<em>He left.</em>' };
    assert.equal(observable(state,msg,'He left.'),'He left.');
    assert.equal(observable(state,msg,'Он ушёл.'),'');
    assert.equal(readable({...msg,is_system:true}),'');
    assert.equal(readable({...msg,is_user:true}),'');
    assert.equal(readable({...msg,mes:'(OOC: расшифруй)'}),'');
});

test('only verified public clues can be compared, observed props never become inventory', () => {
    const state = fixture();
    const scenes = ['На пороге воск. Дверь уже открыта!','Ключ в кармане Ли. Письмо на столе.'];
    const before = structuredClone(state);
    const list = materials(state,{scenes,source:'На пороге воск.'});
    assert.deepEqual(list.map(r=>r.line),['Серебряный ключ','Свеча','Письмо на столе','Дверь уже открыта']);
    assert.ok(!materials(state,{scenes,objects:false}).some(row=>row.line==='Письмо на столе'));
    assert.equal(compareLine('След на полу','СЛЕД на полу.'),'');
    assert.ok(compareLine('След на полу','Свеча').includes('Свеча'));
    assert.ok(showLine(state,'Ли',list[0]).includes('Серебряный ключ'));
    assert.ok(showLine(state,'Ли',list[2]).includes('Письмо на столе'));
    assert.equal(showLine(state,'Ли',{type:'item',line:'Письмо на столе'}),'');
    assert.equal(showLine(state,'Анна',list[0]),'');
    assert.equal(showLine({...state,enc:{}},'Ли',list[0]),'');
    assert.deepEqual(state,before);
});

test('an explicitly saved excerpt survives new replies but never an edit, swipe, or chat change', () => {
    for (const invalidate of [
        state => { state.chat[0].mes = 'Новый ответ'; },
        state => { state.chat[0].swipe_id++; },
        state => { state.id = 'second'; },
    ]) {
        const message = {mes:'Найден конверт',swipe_id:0};
        const state = {chat:[message],id:'first',getCurrentChatId() { return this.id; }};
        pinQuote(message.mes,watchMessages(()=>state,[message]));
        state.chat.push({mes:'Кто-то уходит'});
        assert.equal(materials(fixture())[0].line,message.mes);
        invalidate(state);
        assert.equal(savedQuote(),'');
    }
});

test('a contradiction requires both visible translations and both public originals', () => {
    const state = fixture();
    const display = 'Я ждал у входа';
    const earlier = { mes:'I was inside',extra:{display_text:'Я был внутри'} };
    const message = { mes:'I was outside',extra:{display_text:display,elephant_game:{state:{skills:{insight:2}}}} };
    const clue = { earlier, message, before:earlier.extra.display_text, raw:{before:earlier.mes,now:message.mes} };
    assert.ok(publicPair(state,clue,display,{}));
    for (const option of ['effects','storyArt','separateVoices']) assert.ok(!publicPair(state,clue,display,{[option]:false}));
    assert.ok(!publicPair(state,clue,'Никого не видел',{}));
    message.extra.elephant_game.state.skills.insight = 1;
    assert.ok(!publicPair(state,clue,display,{}));
    message.extra.elephant_game.state.skills.insight = 2;
    state.secrets.push({fact:'I was inside',literals:[]});
    assert.ok(!publicPair(state,clue,display,{}));
    state.secrets.pop();
    earlier.mes='<think>I was inside</think>Cannot remember';
    assert.ok(!publicPair(state,clue,display,{}));
});
