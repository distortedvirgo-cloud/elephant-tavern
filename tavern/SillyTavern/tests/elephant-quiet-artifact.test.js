import test from 'node:test';
import assert from 'node:assert/strict';
import * as Store from '../public/scripts/elephant/artifact/store.js';

function fixture(t) {
    const items = [];
    let calls = 0;
    const c = {
        getCurrentChatId: () => 'gallery',
        chatMetadata: {}, chat: [{ name:'Лев', mes:'У вас в руке сканер.' }],
        characterId: 0, name1:'Ира', characters:[{ name:'Лев' }],
        extensionSettings: { elephant_stage: { allowMainModel:true } },
        async generateRaw() { calls++; return JSON.stringify({candidate:null}); },
    };
    const globals = {
        SillyTavern: {getContext:() => c},
        ElephantGame: {isActive:() => true, currentState:() => ({items})},
        window: new EventTarget(),
    };
    for (const [key,value] of Object.entries(globals)) {
        const old = globalThis[key];
        globalThis[key] = value;
        t.after(() => { if (old === undefined) delete globalThis[key]; else globalThis[key] = old; });
    }
    c.chatMetadata.elephant_artifact = {
        checkedBag:'[]',
        proposal:{
            anchor: Store.artifactTimelineKeys()[0],
            artifact:{id:'scanner',title:'Сканер',pages:[{id:'home'}]},
            verifiedAccess:{quote:c.chat[0].mes,access:'held'},
        },
    };
    return { c, items, calls:() => calls };
}

test('a skipped offer expires with the turn without repeatedly paying to recreate it', async t => {
    const {c,items,calls} = fixture(t);
    assert.equal(Store.getArtifactState().status,'proposed');
    c.chat.push({is_user:true,mes:'Иду дальше.'}, {mes:'На улице темно.'});
    assert.equal(Store.getArtifactState().proposal,null);
    assert.equal(await Store.acceptArtifact(),false);
    for (let i = 0; i < 6; i++) {
        c.chat.push({mes:'Мимо проехал автобус.'});
        assert.equal(Store.getArtifactState().autoEligible,false);
    }
    assert.equal(calls(),0);
    items.push('Пропуск');
    assert.equal(Store.getArtifactState().autoEligible,true);
    assert.equal(Store.getArtifactState().proposal,null);
});

test('an expired offer can be rechecked manually without granting ownership', async t => {
    const {c,calls} = fixture(t);
    c.chat.push({mes:'Лев забрал сканер.'});
    assert.equal(await Store.proposeArtifact('Сканер'),false);
    assert.equal(calls(),1);
    assert.equal(Store.getArtifactState().status,'unavailable');
    assert.equal(Store.getArtifactState().proposal,null);
    assert.equal(Store.getArtifactState().active,null);
});

test('a deferred offer stays out of background checks even after an inventory change', async t => {
    const {items,calls} = fixture(t);
    assert.equal(await Store.deferArtifact(),true);
    items.push('Билет');
    const state = Store.getArtifactState();
    assert.equal(state.status,'deferred');
    assert.equal(state.autoEligible,false);
    assert.equal(state.proposal.title,'Сканер');
    assert.equal(calls(),0);
});
