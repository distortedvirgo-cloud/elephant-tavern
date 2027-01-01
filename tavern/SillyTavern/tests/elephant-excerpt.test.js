import test from 'node:test';
import assert from 'node:assert/strict';
import { shownExcerpt, sourcedExcerpt } from '../public/scripts/elephant/memory/excerpt.js';
import { hashText } from '../public/scripts/elephant/memory/translate.js';

const quote = 'The gate is locked.';
const shown = 'Ворота заперты.';
function translated(mes = quote, text = shown) {
    return { mes, extra: { display_text: text, em_tr: { src: hashText(mes), text } } };
}

test('return only a complete visible line or one corresponding sentence, never the surrounding paragraph', () => {
    const m = translated('<!--actor --> *Fog. The gate is locked. No one came.*\n\n<!--actor Li--> "Stop!"',
        '<!--actor --> *Туман. Ворота заперты. Никто не пришёл.*\n\n<!--actor Li--> «Стой!»');
    const before = structuredClone(m);
    assert.equal(shownExcerpt(m, quote), shown);
    assert.equal(shownExcerpt(m, 'The gate is locked'), shown);
    assert.equal(shownExcerpt(m, 'Fog. The gate is locked. No one came.'), 'Туман. Ворота заперты. Никто не пришёл.');
    assert.equal(shownExcerpt(m, 'gate is locked'), 'gate is locked');
    assert.equal(shownExcerpt(m, 'Stop!'), 'Стой!');
    assert.deepEqual(m, before);
});

test('one complete utterance can be isolated even with a colour tag and narration on the same line', () => {
    const m = translated('<!--actor Mara--> She paused. <font color="#ab5312">"The gate is locked."</font> "We should go."',
        '<!--actor Mara--> Она помедлила. <font color="#ab5312">«Ворота заперты.»</font> «Надо идти.»');
    assert.equal(shownExcerpt(m, quote), shown);
    assert.equal(shownExcerpt(m, '"The gate is locked."'), '«Ворота заперты.»');
    assert.equal(shownExcerpt(m, 'We should go.'), 'Надо идти.');
    assert.equal(shownExcerpt(translated('"Stop!"', '— Стой!'), 'Stop!'), 'Стой!');
    assert.equal(shownExcerpt(translated('"Stop!"', '— Стой! — крикнул он.'), 'Stop!'), 'Stop!');
});

test('ambiguous repeats, extra prose, omitted lines, changed actors and altered quantities keep the exact original', () => {
    for (const [source, display] of [
        [quote + ' ' + quote, shown + ' ' + shown],
        [quote + '\n' + quote, shown + '\n' + shown],
        [quote, shown + ' Ловушка под мостом.'],
        [quote, 'Ворота заперты — за ними ловушка.'],
        [quote, 'Ворота заперты?'],
        [quote + '\nA stranger.', shown + '\n' + shown],
        [quote + ' Then they left.', 'Они ушли.'],
        [quote + '\nNo one came.', shown],
        ['"' + quote + '"', '«Ворота заперты. Нас ждут.»'],
        ['"The gate is locked." "Stop!"', '«Стой!»'],
        ['<!--actor Mara--> ' + quote, '<!--actor Jo--> ' + shown],
        ['<!--actor Jo--> ' + quote + '\nRun!', shown + '\n<!--actor Jo--> Беги!'],
        [quote, 'Ворота № 12 заперты.'],
        [quote, 'Я'.repeat(150)],
    ]) assert.equal(shownExcerpt(translated(source, display), quote), quote, source);
    assert.equal(shownExcerpt(translated('Score -3.', 'Счёт 3.'), 'Score -3.'), 'Score -3.');
    assert.equal(shownExcerpt(translated('Gate 12.', 'Ворота 21.'), 'Gate 12.'), 'Gate 12.');
});

test('drafts, comments, fenced code, documents, trackers and hidden elements never become excerpts', () => {
    for (const wrap of [
        x => '<think>' + x + '</think>', x => '<analysis>' + x + '</analysis>',
        x => '<!-- ' + x + ' -->', x => '```\n' + x + '\n```',
        x => '<!-- VTK_START -->\n' + x + '\n<!-- VTK_END -->',
        x => '[ 🕐 17:30 | 📍 ' + x + ' | 🌤 Clear ]',
        x => '<span hidden>' + x + '</span>', x => '<style>' + x + '</style>',
        x => '<div style="display:none">' + x + '</div>',
    ]) assert.equal(shownExcerpt(translated(wrap(quote), wrap(shown)), quote), quote);
    const m = translated('<think>Private</think>\n' + quote, '<think>Черновик</think>\n' + shown);
    assert.equal(shownExcerpt(m, quote), shown);
});

test('a replaced display, disabled translation, user message, system message or edited source cannot reuse a stored translation', () => {
    for (const change of [
        m => { m.extra.display_text = 'Подмена'; },
        m => { delete m.extra.display_text; },
        m => { m.extra.em_tr.hidden = true; },
        m => { delete m.extra.em_tr; },
        m => { m.is_user = true; },
        m => { m.is_system = true; },
        m => { m.mes += ' More.'; },
    ]) {
        const m = translated();
        change(m);
        assert.equal(shownExcerpt(m, quote), quote);
    }
});

test('a receipt must refer to the current source index, hash and swipe, including same-text swipes', () => {
    const m = translated();
    const chat = [{ is_user: true, mes: 'I look.' }, m];
    const receipt = [1, hashText(m.mes), 0];
    assert.equal(sourcedExcerpt(chat, receipt, quote), shown);
    for (const source of [null, [], [2, receipt[1], 0], [1, 'stale', 0], [1, receipt[1], 1], ['1', receipt[1], 0]]) {
        assert.equal(sourcedExcerpt(chat, source, quote), quote);
    }
    m.swipe_id = 1;
    assert.equal(sourcedExcerpt(chat, receipt, quote), quote);
    m.swipe_id = 0;
    m.mes += '\nWind.';
    m.extra.em_tr.src = hashText(m.mes);
    assert.equal(sourcedExcerpt(chat, receipt, quote), quote);
});
