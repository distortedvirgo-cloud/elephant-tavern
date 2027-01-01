import test from 'node:test';
import assert from 'node:assert/strict';
import { trimAttribution } from '../public/scripts/elephant/voices/attribution.js';

function keeps(text, speaker, expected, fx) {
    const start = text.indexOf(expected);
    assert.notEqual(start, -1);
    assert.deepEqual(trimAttribution(text, speaker, fx), { start, end: start + expected.length }, text);
}

test('only slice off a matching, unqualified speech tag', () => {
    keeps('  Павел сказал: «Пора».  ', 'Павел', '«Пора».');
    keeps('Вера произнесла: „Пора“.', 'Вера', '„Пора“.');
    keeps('«Ты здесь?» — сказал Павел.', 'Павел', '«Ты здесь?»');
    keeps('— Не уходи! — Вера сказала.', 'Вера', '— Не уходи!');
    keeps('  Vera said, “I’m here.”  ', 'Vera', '“I’m here.”');
    keeps('  Вера said, “Wait!”', 'Вера', '“Wait!”');
    keeps('"Don\'t move!" said Mary Jane.', 'Mary Jane', '"Don\'t move!"');
    keeps('“Wait 🕐!” Vera said.', 'Vera', '“Wait 🕐!”');
});

test('a descriptive voice tag requires the matching visible effect', () => {
    for (const [text, speaker, fx, expected] of [
        ['Вера прошептала: «Тише…»', 'Вера', 'whisper', '«Тише…»'],
        ['— Нет! — крикнула Вера.', 'Вера', 'shout', '— Нет!'],
        ['“Come here.” Vera whispered.', 'Vera', 'whisper', '“Come here.”'],
        ['Vera shouted, "STOP!"', 'Vera', 'shout', '"STOP!"'],
    ]) {
        keeps(text, speaker, expected, fx);
        assert.equal(trimAttribution(text, speaker), null);
        assert.equal(trimAttribution(text, speaker, fx === 'shout' ? 'whisper' : 'shout'), null);
    }
});

test('preserve actions, addressees, negation, other speakers and uncertain attributions', () => {
    for (const text of [
        'Вера не сказала: «Да!»', 'Вера тихо сказала: «Да!»', 'Вера сказала Павлу: «Да!»',
        '— Да! — сказала Вера и встала.', '— Да! — сказала Вера, не оборачиваясь.',
        '— Стой! — крикнула Вера из окна.', '— Стой! — крикнула Вера Павлу.',
        '— Стой! — крикнула Верана.', '— Стой! — крикнула Лена.',
        '— Стой! — крикнула не Вера.', '— Ты здесь? — спросила Вера.',
        'Вера сказала: «Лев, стой!»', 'Вера сказала: «Где Павел?»',
        'Голос Веры сказал: «Тише!»', 'Вера сказала: *вздох* «Да!»',
    ]) assert.equal(trimAttribution(text, 'Вера', 'shout'), null, text);
    for (const text of [
        'Vera never said, “Go!”', '“Go!” Vera shouted to Pavel.',
        '“Go!” Vera said gently.', '“Go!” Vera said, turning away.',
        '“Go!” Vera and Tom shouted.', '“Go!” Vera said?',
        '“Да!” сказала Vera.', 'Сказала Vera, “Да!”',
    ]) assert.equal(trimAttribution(text, 'Vera', 'shout'), null, text);
});

test('leave incomplete punctuation, multiple utterances and embedded quotations intact', () => {
    for (const text of [
        '— Да, — сказала Вера.', '«Да», — сказала Вера.', '«Да» — сказала Вера.',
        '— Да. — сказала Вера. — Нет!', 'Вера сказала: «Эй! Сюда!»',
        'Вера сказала: «Да!»\n«Нет!»', 'Вера сказала: «Он сказал „нет“.»',
        'Вера сказала: «Да!"', 'Вера сказала: Да!', 'Вера сказала: «…»',
        '«Нет!»', '— Вера сказала: «Нет!»', 'Вера: Нет!', '«Нет!» — сказала Вера',
    ]) assert.equal(trimAttribution(text, 'Вера'), null, text);
    for (const text of [
        '“Yes,” Vera said.', '“Yes”, Vera said.', 'Vera said, “She said “hello”.”',
        'Vera said, "I heard \'stop\'!"', '"Yes!" Vera said. "No!"',
    ]) assert.equal(trimAttribution(text, 'Vera'), null, text);
});

test('no change without an explicit public name or when the input is unusable', () => {
    for (const name of ['', undefined, null, 'Она', 'Система', 'Narrator', 'Voice', '.*', 'Вера (NPC)']) {
        assert.equal(trimAttribution(`${name} said, "Wait!"`, name), null);
    }
    for (const text of [null, {}, 5, '', ' '.repeat(4000)]) assert.equal(trimAttribution(text, 'Вера'), null);
});
