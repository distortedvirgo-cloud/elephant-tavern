import test from 'node:test';
import assert from 'node:assert/strict';
import { maintain, settings, emptyData, translateForDisplay, translateOutgoing } from '../public/scripts/elephant/memory/index.js';
import { ensureArsenal, beforeGenerate } from '../public/scripts/elephant/director/index.js';

// Deferred provider responses let the next message, edit or chat change win deterministically.
function fixture(t) {
    const original = globalThis.SillyTavern;
    t.after(() => {
        if (original) globalThis.SillyTavern = original;
        else delete globalThis.SillyTavern;
    });
    const calls = [];
    const prompts = {};
    const data = emptyData();
    const chat = Array.from({length:6}, (_, i) => ({ name:'Анна', mes:'Line ' + i, send_date:i + 1 }));
    const c = {
        name1:'Игрок', name2:'Анна', chat, chatMetadata:{ elephant_memory:data }, characterId:0,
        characters:[{ name:'Анна', avatar:'anna.png' }, { name:'Лев', avatar:'lev.png' }],
        getThumbnailUrl:(_, name) => name,
        getCurrentChatId:() => 'chat',
        extensionSettings:{
            elephant_stage:{ helperProfile:'local' },
            elephant_director:{ enabled:true },
        },
        ConnectionManagerRequestService:{
            sendRequest: (profile, messages) => new Promise(resolve => calls.push({messages,resolve})),
        },
        setExtensionPrompt(name, value) { prompts[name] = value; },
        saveSettingsDebounced() {},
        saveChat:async () => { c.saved = true; },
    };
    globalThis.SillyTavern = { getContext:() => c };
    Object.assign(settings(), {
        helperProfile:'local', stateEvery:100, keepRecent:2, sceneChunk:2, maxChunksPerRun:1,
        translateEnabled:true, translateIncoming:true, translateOutgoing:true,
    });
    return { c, data, chat, calls, prompts };
}

test('a pending summary never blocks the next turn or rewrites its prompt halfway through', async t => {
    const { data, chat, calls, prompts } = fixture(t);
    const pending = maintain();
    assert.equal(maintain(), pending);
    assert.equal(calls.length, 1);
    const draft = chat.slice();
    const interceptor = globalThis.elephantMemory_interceptor;
    const settled = await Promise.race([
        interceptor(draft, 8192, null, 'normal').then(() => true),
        new Promise(resolve => setImmediate(() => resolve(false))),
    ]);
    chat.push({is_user:true, mes:'Привет!'});
    calls[0].resolve('Сводка первых двух сообщений');
    await pending;
    assert.equal(settled, true);
    assert.equal(data.summarizedUpTo, 2);
    assert.equal(prompts.elephant_memory_longterm, '');
    assert.equal(draft[0].extra, undefined);
    await interceptor(draft, 8192, null, 'normal');
    assert.match(prompts.elephant_memory_longterm, /Сводка первых/);
    assert.equal(draft[0].extra[Symbol.for('ignore')], true);
    assert.equal(draft[1].extra[Symbol.for('ignore')], true);
    assert.equal(draft[2].extra, undefined);
});

test('a changed source aborts background summarization before it can hide a message', async t => {
    const { chat, calls, data } = fixture(t);
    const pending = maintain();
    chat[0].mes = 'Changed in place';
    calls[0].resolve('Outdated summary');
    await pending;
    assert.equal(data.summarizedUpTo, 0);
    assert.deepEqual(data.scenes, []);
});

test('clearing memory invalidates an unfinished state update and skips the critic request', async t => {
    const { c, calls, data } = fixture(t);
    settings().keepRecent = 10;
    const pending = maintain({forceState:true});
    c.chatMetadata.elephant_memory = emptyData();
    calls[0].resolve('Old story');
    await pending;
    assert.equal(calls.length, 1);
    assert.equal(data.state, '');
    assert.equal(c.chatMetadata.elephant_memory.state, '');
});

test('a late translation cannot overwrite a same-text swipe or an edited player line', async t => {
    const { c, chat, calls } = fixture(t);
    const incoming = translateForDisplay(5);
    chat[5].swipe_id = 1;
    calls[0].resolve('Перевод старого варианта');
    assert.equal(await incoming, false);
    assert.equal(chat[5].extra.display_text, undefined);
    assert.equal(c.saved, undefined);
    chat.push({ is_user:true, mes:'Привет!' });
    const outgoing = translateOutgoing(6);
    chat[6].mes = 'Передумал.';
    calls[1].resolve('Hi!');
    await outgoing;
    assert.equal(chat[6].mes, 'Передумал.');
    assert.equal(chat[6].extra.display_text, undefined);
});

test('director shares warm-up for one card but not across different characters', async t => {
    const { c, calls } = fixture(t);
    const first = ensureArsenal();
    const again = ensureArsenal();
    c.characterId = 1;
    const next = ensureArsenal();
    assert.equal(calls.length, 2);
    calls[0].resolve('{"abilities":["one"]}');
    calls[1].resolve('{"abilities":["two"]}');
    assert.equal(await first, null);
    assert.equal(await again, null);
    assert.equal((await next).abilities, '- two');
    assert.equal(c.extensionSettings.elephant_director.arsenal['anna.png'], undefined);
});

test('director discards a plan when the player has changed the source message', async t => {
    const { chat, calls, prompts, c } = fixture(t);
    c.characters[0].data = { extensions:{elephant:{arsenal:'Lockpick'}} };
    const message = {is_user:true,mes:'Knock'};
    chat.push(message);
    const pending = beforeGenerate(chat,8192,null,'normal');
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(calls.length, 1);
    message.mes = 'Leave';
    calls[0].resolve('{"move":"Answer the door"}');
    await pending;
    assert.equal(prompts.elephant_director,'');
    assert.equal(message.extra.elephant_director,undefined);
    assert.deepEqual(c.chatMetadata.elephant_director.moves,[]);
});

test('overlapping translation commands share one call and the next request reuses its result', async t => {
    const { chat, calls } = fixture(t);
    const one = translateForDisplay(5);
    const two = translateForDisplay(5);
    assert.equal(calls.length,1);
    calls[0].resolve('Пятая реплика');
    assert.deepEqual(await Promise.all([one,two]), [true,true]);
    assert.equal(chat[5].extra.display_text,'Пятая реплика');
    assert.equal(await translateForDisplay(5), true);
    assert.equal(calls.length,1);
});

test('an in-flight automatic toolbox cannot replace a user edit', async t => {
    const { c, calls } = fixture(t);
    const auto = ensureArsenal();
    const saved = {edited:true,abilities:'- Перевод'};
    c.extensionSettings.elephant_director.arsenal['anna.png'] = saved;
    calls[0].resolve('{"abilities":["Новый вариант"]}');
    assert.equal(await auto,null);
    assert.equal(await ensureArsenal(),saved);
    assert.equal(calls.length,1);
});

test('director plans once, reuses the result on continue and replaces it on swipe', async t => {
    const { c, chat, calls, prompts } = fixture(t);
    c.characters[0].data = { extensions:{elephant:{arsenal:'Lockpick'}} };
    chat.push({is_user:true,mes:'Knock'});
    const plan = async (type, index, move) => {
        const pending = beforeGenerate(chat,8192,null,type);
        await new Promise(resolve => setImmediate(resolve));
        calls[index].resolve(JSON.stringify({move}));
        await pending;
    };
    await plan('normal',0,'Open door');
    assert.match(prompts.elephant_director,/Open door/);
    chat.push({mes:'The door opens.'});
    await beforeGenerate(chat,8192,null,'continue');
    assert.equal(calls.length, 1);
    assert.match(prompts.elephant_director,/Open door/);
    await plan('swipe',1,'Call guard');
    assert.match(prompts.elephant_director,/Call guard/);
    assert.deepEqual(c.chatMetadata.elephant_director.moves.map(m=>m.move),['Call guard']);
});
