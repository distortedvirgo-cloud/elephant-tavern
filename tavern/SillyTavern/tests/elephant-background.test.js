import test from 'node:test';
import assert from 'node:assert/strict';
import { replyCache, watchMessages } from '../public/scripts/elephant/chat/background.js';

function fixture() {
    const reply = { mes: 'One', swipe_id: 0 };
    const state = { id: 'a', chat: [{mes:'Question'}, reply], getCurrentChatId() { return this.id; } };
    const watch = atEnd => watchMessages(() => state, state.chat, {atEnd});
    return { state, reply, watch };
}

test('a review survives further conversation, suggestions belong to the last turn', () => {
    const {state,watch} = fixture();
    const review = watch(false);
    const ideas = watch(true);
    state.chat.push({mes:'Two'});
    assert.ok(review());
    assert.equal(ideas(),false);
    state.chat[0].mes = 'Edited question';
    assert.equal(review(),false);
});

test('invalidate work on a swipe, deletion, copied chat, changed ID or replaced reply', () => {
    for (const change of [
        s => s.chat[1].swipe_id++,
        s => s.chat.shift(),
        s => { s.chat = s.chat.slice(); },
        s => { s.id = 'b'; },
        s => { s.chat[1] = {...s.chat[1]}; },
    ]) {
        const {state,watch} = fixture();
        const valid = watch(false);
        change(state);
        assert.equal(valid(),false);
    }
});

test('the scene and chat share in-flight and completed replies, retry after failure or empty output', async () => {
    const {reply,watch} = fixture();
    const cache = replyCache();
    const request = fn => cache(reply,watch(true),fn);
    await assert.rejects(request(async () => { throw Error('offline'); }), /offline/);
    assert.deepEqual(await request(async () => []), []);
    let calls = 0;
    const load = async () => [++calls];
    assert.deepEqual(await Promise.all([request(load), request(load)]), [[1],[1]]);
    assert.deepEqual(await request(load),[1]);
    assert.equal(calls,1);
});

test('late ideas cannot hide a new request on the same message object', async () => {
    const {reply,watch} = fixture();
    const cache = replyCache();
    let resolve;
    const old = cache(reply,watch(true),() => new Promise(r => { resolve = r; }));
    reply.mes = 'Edited';
    const fresh = cache(reply,watch(true),async () => ['new']);
    resolve(['old']);
    assert.deepEqual(await old,[]);
    assert.deepEqual(await fresh,['new']);
    assert.deepEqual(await cache(reply,watch(true),async () => ['oops']),['new']);
});
