import test from 'node:test';
import assert from 'node:assert/strict';
import { chooseBeat, speechCues } from '../public/scripts/elephant/voices/beats.js';
import { wordPlan, motionUnits } from '../public/scripts/elephant/voices/words.js';

function accents(lines, direction, aligned = true) {
    const cues = speechCues(lines, direction?.cast);
    const beat = chooseBeat(lines, direction, aligned, direction?.cast, cues);
    return wordPlan(lines, beat, direction, cues);
}

test('multiple voices in a single answer get independent, bounded accents', () => {
    const lines = ['Анна: «Т-тише, тут кто-то есть!»', 'Лев: «СТОЙ!»', 'Тая: «Они всё слышат», — прошептала она.'];
    const plan = accents(lines);
    assert.deepEqual(plan.get(0), {phrase:'Т-тише',fx:'stammer'});
    assert.deepEqual(plan.get(1), {phrase:'СТОЙ',fx:'shout'});
    assert.deepEqual(plan.get(2), {phrase:'слышат',fx:'whisper'});
    assert.equal(accents(Array.from({length:100}, () => '«Н-нет…»')).size, 3);
});

test('directed words override local guesses, including on a shifted line', () => {
    const direction = {beat:1,fx:'hypnosis',focus:'старый мост'};
    const reply = ['«Вспомни старый мост», — прошептал он.', '«ТЫ КТО?!»'];
    assert.deepEqual(accents(reply,direction).get(0), {phrase:'старый мост',fx:'hypnosis'});
    const shifted = ['У реки туман.', ...reply];
    assert.deepEqual(accents(shifted,direction,false).get(1), {phrase:'старый мост',fx:'hypnosis'});
    assert.deepEqual(accents(shifted,direction,false).get(2), {phrase:'КТО',fx:'shout'});
    assert.equal(chooseBeat(['старый мост','старый мост'], direction, false), null);
});

test('translations select visible words in the target language only', () => {
    const lines = ['«Я не могу это забыть…»', '«П-подожди!»'];
    const plan = accents(lines,{beat:1,fx:'thought',focus:'forget'});
    assert.deepEqual(plan.get(0), {phrase:'забыть',fx:'thought'});
    assert.deepEqual(plan.get(1), {phrase:'П-подожди',fx:'stammer'});
    assert.deepEqual(accents(['She whispered softly.', '“Look behind you.”']).get(1), {phrase:'behind', fx:'whisper'});
    for (const [index, word] of plan) assert.ok(lines[index].includes(word.phrase));
});

test('speech tags never carry over to an explicitly different speaker', () => {
    const lines = ['Голос у неё дрогнул.', '«Слышишь?»'];
    assert.equal(accents(lines).get(1).fx,'fear');
    assert.equal(accents(lines,{cast:['Аня','Лев']}).has(1),false);
    assert.equal(accents(['Аня: Голос дрогнул.', 'Лев: «Подожди.»']).has(1),false);
    assert.equal(accents(['Аня: Голос дрогнул.', 'Аня: «Подожди.»']).get(1).fx,'fear');
});

test('neutral prose, ordinary hyphens and negated cues get no word motion', () => {
    for (const line of ['Он сел в кресло.', '«Кто-то пришёл».', 'Эта дверь открывается по-другому.', 'Она не кричит.', 'I never shouted.', 'Голос не дрогнул.', 'Она не шепчет.']) {
        assert.equal(accents([line]).size, 0, line);
    }
});

test('ringing, cold, signal and interrupted lines retain local character', () => {
    const samples = [
        ['Дзынь! Дверь открылась.', 'Дзынь', 'chime'],
        ['«Уходи», — произнесла она ледяным голосом.', 'Уходи', 'cold'],
        ['Голос по рации. «Приём!»','Приём','signal'],
        ['«Н‑нет…»','Н‑нет','stammer'],
    ];
    for (const [line,phrase,fx] of samples) assert.deepEqual(accents([line]).get(0),{phrase,fx});
    assert.deepEqual(accents(['Лев: «Я не—»','Аня: «Хватит!»']).get(1),{phrase:'Хватит',fx:'shout'});
});

test('a visual accent cannot break an inline interactive prop', () => {
    const lines = ['«Отдай серебряный ключ!»'];
    const item = {quote:'серебряный ключ',name:'Ключ'};
    assert.equal(accents(lines,{fx:'shout',beat:1,focus:'ключ',objects:[item]}).size,0);
    assert.equal(accents(lines,{fx:'shout',beat:1,focus:'ключ',objects:[{quote:'ключ',name:'Ключ'}]}).size,0);
    assert.equal(accents(lines,{fx:'shout',beat:1,focus:'Отдай',objects:[item]}).get(0).phrase,'Отдай');
});

test('letter motion keeps multiword wrapping and joined scripts intact', () => {
    assert.deepEqual(motionUnits('Т-тише'), [...'Т-тише']);
    assert.deepEqual(motionUnits('Красный  код'), ['Красный','  ','код']);
    for (const word of ['моё🙃', 'й', 'שלום', 'بالعربية', 'x'.repeat(30), 'four words are enough']) {
        assert.deepEqual(motionUnits(word), []);
    }
});
