import test from 'node:test';
import assert from 'node:assert/strict';
import { voiceIndex, identify } from '../public/scripts/elephant/voices/bubbles.js';
import { cleanDirection, directionPrompt, readReport } from '../public/scripts/elephant/voices/direction.js';
import { parseSceneJson } from '../public/scripts/elephant/stage/scene.js';

const voices = voiceIndex({ a: { name: 'Мира', color: 'ffbbbb' } }, '<!--voice Лев=#aaCCff-->');

test('actor markers take priority, even for explicit anonymous narration', () => {
    assert.equal(identify('Something happened.', '#ffbbbb', 'Лев', '', voices), 'Лев');
    assert.equal(identify('Мира подошла.', '#ffbbbb', '', 'Мира', voices), '');
    assert.equal(identify('За дверью стало тихо.', '', undefined, undefined, voices), '');
});

test('legacy dialogue supports names, voice colors and helper fallback', () => {
    assert.equal(identify('«Кто там?»', '#aaccff', undefined, 'Мира', voices), 'Лев');
    assert.equal(identify('Мира: Подожди!', '', undefined, '', voices), 'Мира');
    assert.equal(identify('Лев замер.', '', undefined, undefined, voices), 'Лев');
    assert.equal(identify('Он остановился.', '', undefined, 'Лев', voices), 'Лев');
    const ambiguous = voiceIndex({}, '<!--voice One=#ff0033--><!--voice Two=#ff0033-->');
    assert.equal(identify('...', 'ff0033', undefined, undefined, ambiguous), '');
});

test('decoration is bound to the exact reply and only accepts bounded fields', () => {
    const raw = { beat: 200, art: 'a'.repeat(1801), cast: ['Лев', '<script>'], fx: 'other', overlay: 'true' };
    const plan = cleanDirection(raw, 'One');
    assert.notEqual(plan.hash, cleanDirection(raw, 'Two').hash);
    assert.deepEqual(plan.cast, ['Лев', '']);
    assert.equal(plan.fx + plan.art, '');
    assert.equal(plan.beat, 0);
    assert.equal(plan.overlay, false);
});

test('art is optional, a damaged final decoration does not invalidate scene state', () => {
    const parsed = readReport('{"location":"Крыша","direction":{"cast":["Лев"]}}', parseSceneJson);
    assert.equal(parsed.direction.cast[0], 'Лев');
    assert.ok(!JSON.stringify(parsed).includes('direction'));
    assert.equal(readReport('{"location":"Крыша","direction":{"art":"<bad"}', parseSceneJson).location, 'Крыша');
    assert.equal(readReport('broken', parseSceneJson), null);
    assert.equal(directionPrompt({ separateVoices: false, sceneObjects: false }), '');
    assert.ok(!directionPrompt({ effects: false }).includes('svg'));
    assert.ok(directionPrompt({}).includes('svg'));
});

import { sceneObjects, objectIndex } from '../public/scripts/elephant/voices/objects.js';

test('interactive objects require evidence in the visible reply and safe draft actions', () => {
    const raw = [{ quote:'ключ', name:'Ключ', actions:['Проверяю ключ','/send','<script>','Проверяю ключ'] }];
    assert.deepEqual(sceneObjects(raw, '<think>ключ</think> Выключатель'), []);
    assert.deepEqual(sceneObjects(raw, 'На столе лежит ключ.')[0].actions, ['Проверяю ключ']);
    assert.equal(objectIndex('Ключница и ключ.', 'Ключ'), 11);
    assert.equal(objectIndex('Ключи', 'ключ'), -1);
    assert.ok(directionPrompt({ separateVoices:false }).includes('objects'));
    assert.equal(sceneObjects([...raw,...raw], 'Ключ').length, 1);
});

import { chooseBeat } from '../public/scripts/elephant/voices/beats.js';

test('voice emphasis still works with absent or shifted helper metadata', () => {
    assert.deepEqual(chooseBeat(['Темно.', '«СТОЙ!»']), { index:1, fx:'shout' });
    assert.deepEqual(chooseBeat(['Голос дрогнул.', '«Ты слышал?»'], {beat:5,fx:'warm'}, false), { index:1, fx:'fear' });
    assert.deepEqual(chooseBeat(['She whispered softly.','“Listen.”']), { index:1, fx:'whisper' });
    assert.equal(chooseBeat(['Он открыл дверь.']), null);
    assert.deepEqual(chooseBeat(['«Привет!»'], {beat:1,fx:'warm'}, true), {index:0, fx:'warm'});
    assert.equal(chooseBeat(['«Привет!»']), null);
});

import { checkedProof, lieLine } from '../public/scripts/elephant/voices/lie.js';

test('visible discovery is distinct from accusation, failed check, suspicion or honest mistake', () => {
    for (const t of ['«Ты понимаешь, что она лжёт.»', 'Он отвёл глаза.', 'Она солгала, но ты не заметил.', 'Ты понял, что он не лгал.', 'Ты думаешь, что он лжёт?', 'You suspect she lied.']) assert.equal(lieLine([t]), -1, t);
    for (const t of ['Ты понимаешь, что она лжёт.', 'You realize she lied.', 'Олег выдыхает: «Да. Я соврал.»']) assert.equal(lieLine(['...',t]), 1, t);
    const ok = { skill:'insight', outcome:'success', label_ru:'Распознать ложь' };
    const quote = 'На записи видно, как она берёт ключ.';
    assert.equal(checkedProof(ok, quote, quote), quote);
    assert.equal(checkedProof(ok, quote, 'В комнате темно.'), '');
    assert.equal(checkedProof({...ok,outcome:'fail'}, quote, quote), '');
    assert.equal(checkedProof({...ok,label_ru:'Осмотреть дом'}, quote, quote), '');
    assert.equal(lieLine([quote,quote], quote), -1);
});

test('helper beat accepts decimal strings and normalized effect names only', () => {
    const plan = cleanDirection({ beat: ' 2 ', fx: ' Signal ' }, 'A\nB');
    assert.equal(plan.beat, 2);
    assert.equal(plan.fx, 'signal');
    for (const beat of [true, ['1'], '1e1', '61', '1.2']) {
        assert.equal(cleanDirection({ beat }, 'A').beat, 0);
    }
});
