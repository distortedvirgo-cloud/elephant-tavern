import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPlaces, hasExit } from '../public/scripts/elephant/game/place-history.js';
import { verifyCandidate, heldByOther } from '../public/scripts/elephant/artifact/access.js';
import * as Store from '../public/scripts/elephant/artifact/store.js';

const at = location => ({ location });
const visits = (...labels) => labels.map(location => ({ extra: { elephant_game: { state: at(location) } } }));

test('arrival opens the map without inventing a reverse edge or counting repeated messages', () => {
    const chat = visits('  Вокзал ', 'вокзал', 'Станция', 'Станция');
    assert.equal(hasExit(at('Вокзал'), [], at('вокзал')), false);
    assert.ok(hasExit(at('Вокзал'), chat, at('Станция')));
    const { nodes, route } = buildPlaces(at('Вокзал'), chat, at('Станция'));
    assert.equal(nodes.length, 2);
    assert.equal(nodes[0].visits, 1);
    assert.deepEqual([...nodes[1].arrivals], ['0']);
    assert.deepEqual(route('0'), []);
});

test('shortest known route respects direction, revisits, branches and a long history', () => {
    const chat = visits('A', 'B', 'C', 'D', 'A', 'C', 'A');
    chat[1].swipe_info = visits('Hidden');
    const { nodes, route } = buildPlaces(at('A'), chat, at('A'));
    assert.equal(nodes.length, 4);
    assert.equal(nodes[0].visits, 3);
    assert.deepEqual(route('3'), ['0', '2', '3']);
    const long = visits(...Array.from({ length: 500 }, (_, i) => String(i)));
    assert.equal(buildPlaces(at('0'), long, at('0')).route('499').length, 500);
});

const quote = 'Шото держит в руке ЭМИ-передатчик.';
const device = { message: '0', name: 'ЭМИ-передатчик', quote, access: 'held' };
const npc = { message: 0, name: 'рация', mention: 'рацию', access: 'held', quote: 'Цинъи держит рацию.' };

test('normalizes typography and message numbers, rejects OOC and fabricated evidence', () => {
    const check = (candidate, text) => verifyCandidate({ candidate }, [{ message: 0, text }]);
    assert.ok(check(device, '*Шото держит в руке ЭМИ‑передатчик.*'));
    assert.equal(check(device, 'OOC: ' + quote), null);
    assert.equal(check(device, 'Цинъи держит рацию.'), null);
    assert.equal(check({ ...device, name: 'ошейник' }, quote), null);
    const evidence = [{ message: 0, role: 'character', speaker: 'Цинъи', text: npc.quote + ' ' + quote }];
    assert.ok(heldByOther(verifyCandidate({ candidate: npc }, evidence), evidence, 'Шото', ['Цинъи']));
    assert.equal(heldByOther(verifyCandidate({ candidate: device }, evidence), evidence, 'Шото', ['Цинъи']), false);
});

function setup(t, replies, items = []) {
    const calls = [];
    const c = {
        chatMetadata: {}, chat: [{ name: 'Цинъи', mes: npc.quote + ' ' + quote }], characterId: 0,
        characters: [{ name: 'Цинъи' }], name1: 'Шото', getCurrentChatId: () => 'one',
        extensionSettings: { elephant_stage: { allowMainModel: true } },
        async generateRaw({ prompt }) {
            calls.push({ system: prompt[0].content, input: JSON.parse(prompt[1].content) });
            const answer = replies.shift();
            return JSON.stringify(typeof answer === 'function' ? answer(c) : answer);
        },
    };
    const scope = {
        SillyTavern: { getContext: () => c }, window: new EventTarget(),
        ElephantGame: { isActive: () => true, currentState: () => ({ items }) },
        document: { documentElement: { lang: 'ru' }, createElement: () => ({
            content: { textContent: 'Метка 27', querySelectorAll: () => [] },
        }) },
    };
    for (const [k, value] of Object.entries(scope)) {
        const previous = globalThis[k];
        globalThis[k] = value;
        t.after(() => { if (previous === undefined) delete globalThis[k]; else globalThis[k] = previous; });
    }
    return { c, calls };
}
const approval = { accessible: true, holder: 'player' };
const page = { title: device.name, description: 'На экране горит метка.', pages: [{ id: 'one', html: '<b>Метка 27</b>', clue: 'Метка 27' }] };

test('new chat selects the player device, audits with the correct prompt and persists an accepted item', async t => {
    const { calls } = setup(t, [{ candidate: npc, alternative: device }, approval, page]);
    assert.ok(Store.getArtifactState().autoEligible);
    assert.ok(await Store.proposeArtifact());
    assert.equal(calls.length, 3);
    assert.match(calls[1].system, /audit a proposed story item/);
    assert.equal(calls[2].input.verifiedAccess.name, device.name);
    assert.equal(Store.getArtifactState().proof.quote, quote);
    assert.ok(await Store.acceptArtifact());
    assert.equal(Store.getArtifactState().active.title, device.name);
});

test('a later confiscation or contradictory holder blocks design even after an apparent approval', async t => {
    const { c, calls } = setup(t, [{ candidate: device }, { accessible: true, holder: 'npc' }]);
    c.chat.push({ mes: 'Цинъи забрала передатчик.' });
    assert.equal(await Store.proposeArtifact(), false);
    assert.equal(calls.length, 2);
    assert.equal(calls[1].input.evidence.at(-1).message, 1);
    assert.equal(Store.getArtifactState().status, 'unavailable');
});

test('an empty scene does not create an object, a new inventory entry enables another check', async t => {
    const items = [];
    const { c, calls } = setup(t, [{ candidate: null }, { candidate: { ...device, message: 1, quote: device.name } }, approval, page], items);
    c.chat[0].mes = 'Тихий вечер.';
    assert.equal(await Store.proposeArtifact(), false);
    assert.equal(Store.getArtifactState().autoEligible, false);
    items.push(device.name);
    assert.ok(Store.getArtifactState().autoEligible);
    assert.ok(await Store.proposeArtifact());
    assert.equal(calls[1].input.evidence.at(-1).role, 'inventory');
    items.pop();
    assert.equal(await Store.acceptArtifact(), false);
});

test('OOC exchanges are excluded and a changed branch invalidates an in-flight audit', async t => {
    const { c, calls } = setup(t, [{ candidate: device }, ctx => { ctx.chat[0].swipe_id = 1; return approval; }]);
    c.chat.push({ is_user: true, mes: 'OOC: Получаю ключ' }, { mes: 'У тебя ключ.' });
    assert.equal(await Store.proposeArtifact(), false);
    assert.equal(calls.length, 2);
    assert.equal(calls[0].input.evidence.length, 1);
    assert.equal(Store.getArtifactState().proposal, null);
});

test('accepted inventory item follows loss and reacquisition, including the referee input', async t => {
    const items = [device.name];
    setup(t, [{ candidate: { ...device, message: 1, quote: device.name } }, approval, page], items);
    assert.ok(await Store.proposeArtifact());
    assert.ok(await Store.acceptArtifact());
    assert.ok(Store.getArtifactState().active.available);
    items.length = 0;
    assert.equal(Store.getArtifactState().active.available, false);
    assert.equal(Store.artifactForReferee(0).available, false);
    items.push(device.name);
    assert.ok(Store.getArtifactState().active.available);
});

test('confirmed handover is valid even when the previous holder narrated the transfer', async t => {
    const text = 'Цинъи передала Шото рацию.';
    const { c } = setup(t, [{ candidate: { ...npc, quote: text, access: 'granted' } }, approval, { ...page, title: 'Рация' }]);
    c.chat[0].mes = text;
    assert.ok(await Store.proposeArtifact());
    assert.equal(Store.getArtifactState().proposal.access, 'granted');
});

test('a sole NPC possession is vetoed before spending tokens on design', async t => {
    const { c, calls } = setup(t, [{ candidate: npc }]);
    c.chat[0].mes = npc.quote;
    assert.equal(await Store.proposeArtifact(), false);
    assert.equal(calls.length, 1);
    assert.equal(Store.getArtifactState().status, 'unavailable');
});

test('an empty primary choice does not discard an independently verified alternative', async t => {
    const { calls } = setup(t, [{ candidate: null, alternative: device }, approval, page]);
    assert.ok(await Store.proposeArtifact());
    assert.equal(calls[1].input.candidate.name, device.name);
    assert.equal(Store.getArtifactState().proof.quote, quote);
});
