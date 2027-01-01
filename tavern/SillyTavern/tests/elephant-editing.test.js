import { setImmediate } from 'node:timers';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
    DEFAULT_PROMPTS, init, settings, showRecap, syncTranslation, toggleTranslation, translateArtifactText,
    translateForDisplay, translateOutgoing, translationEditSource,
} from '../public/scripts/elephant/memory/index.js';
import { closedParagraphs, isStory, maskDisplay, restoreDisplay } from '../public/scripts/elephant/memory/editing.js';
import { prepareRestore, readBackup, recordChanges, writeBackup } from '../public/scripts/elephant/ooc/backup.js';
import { varsOf } from '../public/scripts/elephant/game/prompts.js';

import { hashText } from '../public/scripts/elephant/memory/translate.js';
import { numberedLines } from '../public/scripts/elephant/voices/direction.js';
import { identify, voiceIndex } from '../public/scripts/elephant/voices/bubbles.js';

const edited = DEFAULT_PROMPTS.translate_edit;
const tick = () => new Promise(resolve => setImmediate(resolve));

function globals(t, values) {
    for (const [key, value] of Object.entries(values)) {
        const previous = Object.getOwnPropertyDescriptor(globalThis, key);
        t.after(() => previous ? Object.defineProperty(globalThis, key, previous) : delete globalThis[key]);
        globalThis[key] = value;
    }
}

function provider(t, source, replies = []) {
    const calls = [];
    const errors = [];
    const msg = { name: 'Jo', mes: source, swipe_id: 0 };
    const c = {
        chat: [msg], chatMetadata: {}, getCurrentChatId: () => 'story',
        name1: 'Player', name2: 'Jo',
        extensionSettings: { elephant_memory: { translatorProfile: 'fixture', translateEnabled: true } },
        ConnectionManagerRequestService: {
            sendRequest: (profile, messages) => {
                calls.push({ profile, system: messages[0].content, input: messages[1].content });
                return replies.shift();
            },
        },
        saveSettingsDebounced() {}, setExtensionPrompt() {},
        saves: 0, saveChat() { c.saves++; },
    };
    globals(t, { SillyTavern: { getContext: () => c }, toastr: { error: message => errors.push(message) } });
    return { c, msg, calls, errors };
}

test('editing shares the translator call and leaves story, custom translation prompt and cache untouched', async t => {
    const original = '<!--actor Jo--> She nodded her head in agreement.\n\n"Wait. Wait!"';
    const { c, msg, calls } = provider(t, original, ['⟦0⟧ Она кивнула.\n«Стой. Стой!»', '⟦0⟧ Она согласно кивнула головой.\n\n«Стой. Стой!»']);
    c.extensionSettings.elephant_memory.prompts = { translator_system: 'My translator.' };
    assert.equal(settings().translateEdit, true);
    assert.ok(await translateForDisplay(0));
    assert.equal(calls[0].system, 'My translator.\n\n' + edited);
    assert.equal(msg.mes, original);
    assert.equal(msg.extra.display_text, '<!--actor Jo--> Она кивнула.\n\n«Стой. Стой!»');
    await syncTranslation(0);
    assert.equal(calls.length, 1);
    settings().translateEdit = false;
    await translateForDisplay(0);
    assert.equal(calls.length, 2);
    assert.equal(calls[1].system, 'My translator.');
    assert.equal(msg.extra.display_text, '<!--actor Jo--> Она согласно кивнула головой.\n\n«Стой. Стой!»');
});

test('OOC, documents, UI, player input and a reply to an OOC request never receive the editing instruction', async t => {
    for (const source of ['[OOC] Explain.', '<!--actor --> (Вне роли: почему?)', '> Dear Jo,', 'SMS: Come home.',
        '<table><tr><td>12</td></tr></table>', '<!-- VTK_START -->Card<!-- VTK_END -->', '1. Wait\n2. Go']) {
        assert.equal(isStory(source), false, source);
    }
    const { c, msg, calls } = provider(t, 'I can explain.', ['Я могу объяснить.', 'Please wait.', 'Пожалуйста, подождите.', '{"translations":["Выход"]}']);
    const player = { is_user: true, mes: 'OOC: tell me what happened.' };
    c.chat.unshift(player);
    await translateForDisplay(1);
    assert.equal(msg.extra.display_text, 'Я могу объяснить.');
    player.mes = 'Подождите, прошу.';
    await translateOutgoing(0);
    assert.equal(player.mes, 'Please wait.');
    await translateForDisplay(0, { force: true });
    assert.equal(player.extra.em_tr.text, 'Подождите, прошу.');
    player.mes = 'Please, wait.';
    await translateForDisplay(0);
    await translateArtifactText(['Exit']);
    assert.equal(calls.length, 4);
    for (const call of calls) assert.ok(!call.system.includes(edited));
});

test('actors, quote colours, numbers and line boundaries are preserved while redundant words may change', () => {
    const source = '<!--actor Jo--> *She nodded slowly.* <font color="#abc">"Room 12."</font>\r\n \r\n<!--actor Li--> "12?"<!--elapsed:30-->';
    const masked = maskDisplay(source);
    assert.equal(restoreDisplay(masked, '*Медленно кивнула.* «Комната 12.»\n⟦1⟧ «12?»'),
        '<!--actor Jo--> *Медленно кивнула.* <font color="#abc">«Комната 12.»</font>\r\n \r\n<!--actor Li--> «12?»<!--elapsed:30-->');
    const inserted = restoreDisplay(masked, '⟦0⟧ *Кивнула.* <font color="red" onclick="x">«Комната 12.»</font>\n⟦1⟧ «12?»⟦2⟧');
    assert.ok(inserted.includes('<font color="#abc">«Комната 12.»</font>'));
    assert.ok(!inserted.includes('onclick'));
    for (const bad of [
        '⟦1⟧ *Кивнула.* «Комната 12.»\n⟦0⟧ «12?»⟦2⟧',
        '⟦0⟧ *Кивнула.* «Комната 13.»\n⟦1⟧ «12?»⟦2⟧',
        '⟦0⟧ *Кивнула.* «Комната 12.»',
        '⟦0⟧ Кивнула. «Комната 12.»\n⟦1⟧ «12?»⟦2⟧',
        '⟦0⟧ *Кивнула.* «Комната 12.»\n⟦1⟧ <img src=x>«12?»⟦2⟧',
    ]) assert.equal(restoreDisplay(masked, bad), null, bad);
});

test('protected foreign speech, nested code, tracker, macros and a literal marker round-trip in place', () => {
    const source = '[🕐 20:10 | 📍 Dock | 🌤]\n<span lang="fr"><!--speech-->Bonjour</span> she said ⟦0⟧ {{user}}.\n\n```html\n<style>.a{color:red}</style>\n```';
    const masked = maskDisplay(source);
    assert.equal(masked.masked, '⟦0⟧\n⟦1⟧ she said ⟦2⟧ ⟦3⟧.\n\n⟦4⟧');
    const output = masked.masked.replace('she said', 'сказала она');
    assert.equal(restoreDisplay(masked, output), source.replace('she said', 'сказала она'));
    assert.equal(restoreDisplay(masked, output.replace('⟦1⟧', 'Привет')), null);
    assert.equal(restoreDisplay(masked, output.replace('⟦2⟧', '⟦4⟧')), null);
    assert.equal(maskDisplay('<!-- VTK_START --><div>Ticket</div><!-- VTK_END -->', true).translatable, false);
});

test('manual original stays visible across updates and cache hits until the player toggles back', async t => {
    const { c, msg, calls } = provider(t, 'Wait.', ['Стой.', 'Иди.']);
    await translateForDisplay(0);
    await toggleTranslation(0);
    await syncTranslation(0);
    await translateForDisplay(0);
    assert.equal(msg.extra.display_text, undefined);
    await toggleTranslation(0);
    assert.equal(msg.extra.display_text, 'Стой.');
    assert.equal(c.saves, 3);
    assert.equal(calls.length, 1);
    msg.mes = 'Go.';
    await Promise.all([syncTranslation(0), syncTranslation(0)]);
    assert.equal(msg.extra.display_text, 'Иди.');
    assert.equal(calls.length, 2);
});

test('changing the editor invalidates a late translation, malformed retranslation keeps the good view without a retry', async t => {
    let resolve;
    const stale = new Promise(done => { resolve = done; });
    const { msg, calls, errors } = provider(t, 'Room 12.', [stale, 'Комната 12.', 'Комната 21.']);
    t.mock.method(console, 'error', () => {});
    const first = translateForDisplay(0);
    translationEditSource.write('New instructions.');
    const second = translateForDisplay(0);
    resolve('Дом 12.');
    assert.deepEqual(await Promise.all([first, second]), [false, true]);
    assert.ok(calls[1].system.endsWith('New instructions.'));
    assert.equal(await translateForDisplay(0, { force: true }), false);
    assert.equal(msg.extra.display_text, 'Комната 12.');
    assert.equal(calls.length, 3);
    assert.equal(errors.length, 1);
});

test('OOC edit preview is read-only and backup round-trip, undo and reset target the same plain text field', t => {
    const { c } = provider(t, 'Wait.');
    const field = {};
    globals(t, { document: { getElementById: id => id === 'em_prompt_select' ? { value: 'translate_edit' } : field } });
    const { id, label, read, write, schema } = translationEditSource;
    assert.equal(read(), edited);
    assert.equal(c.extensionSettings.elephant_memory.prompts, undefined);
    const value = edited + '\n\nKeep <em>the beat</em>.';
    const changes = recordChanges([], [{ id, label, old: read(), value }]);
    const [backup] = readBackup(writeBackup(changes));
    const restored = prepareRestore(backup, read(), schema, varsOf);
    assert.equal(restored.status, 'restore');
    write(restored.value);
    assert.equal(settings().prompts.translate_edit, value);
    assert.deepEqual(field, { value });
    assert.throws(() => write(' '));
    write(restored.old);
    assert.equal(read(), edited);
    assert.deepEqual(recordChanges(changes, [backup], true), []);
});

test('paragraph streaming waits for complete HTML, VTK, comments and code, including blank lines', () => {
    for (const block of ['<div>Hi\n\nthere</div>', '<!-- VTK_START -->Hi\n\nthere<!-- VTK_END -->',
        '<!-- draft\n\nthere -->', '```txt\nHi\n\nthere\n```', '<span lang="fr">Hi\n\nthere</span>']) {
        const source = 'One.\r\n \r\n' + block + '\n\nNext';
        const closed = closedParagraphs(source);
        assert.deepEqual(closed.map(p => p.text), ['One.', block]);
        assert.equal(source.slice(closed.at(-1).end), 'Next');
        assert.equal(closedParagraphs(source.slice(0, source.indexOf('there'))).length, 1);
    }
});

// Exercise the real event subscriptions with a local translator and no visible
// chat DOM. A stream token arrives before SillyTavern has cleaned up that token.
async function streamFixture(t, replies) {
    const { c, msg, calls, errors } = provider(t, '...', replies);
    const handlers = {};
    const clicks = {};
    const classes = new Set();
    c.eventSource = { on: (event, fn) => (handlers[event] ??= []).push(fn) };
    c.eventTypes = new Proxy({}, { get: (_, event) => event });
    const jq = selector => ({
        length: 0,
        append() {}, remove() {}, val() { return 'translate_edit'; },
        each() { return this; }, find() { return this; },
        on(event, fn) { if (event === 'click') clicks[selector] = fn; },
    });
    const doc = {
        body: { classList: { add: key => classes.add(key), remove: key => classes.delete(key), contains: key => classes.has(key) } },
        getElementById() {}, dispatchEvent() {},
    };
    globals(t, { document: doc, Option: class {}, $: jq, jQuery: jq, fetch: async () => ({ text: () => '' }) });
    t.mock.method(globalThis, 'setTimeout', () => 0);
    t.mock.method(console, 'log', () => {});
    await init();
    const emit = (event, ...args) => handlers[event].forEach(fn => fn(...args));
    emit('GENERATION_STARTED', 'normal');
    assert.ok(classes.has('em-tr-veil'));
    return { c, msg, calls, errors, emit, clicks, classes };
}

test('streamed paragraphs keep distinct translations of identical lines and finish the tail in one call', async t => {
    let finish;
    const pending = new Promise(done => { finish = done; });
    const { msg, calls, emit, classes } = await streamFixture(t, ['Иди.', pending, 'Дальше.\n\nКонец.']);
    msg.mes = 'Go.\n\nGo.\n\nNext.\n\nLast.';
    emit('STREAM_TOKEN_RECEIVED', '<think>unpublished</think>' + msg.mes);
    await tick();
    assert.equal(calls.length, 2);
    emit('MESSAGE_RECEIVED', 0);
    finish('Идите.');
    await tick();
    assert.equal(calls.length, 3);
    for (const call of calls) {
        assert.ok(call.system.includes(edited));
        assert.ok(!call.input.includes('unpublished'));
    }
    assert.ok(calls[2].input.includes('Иди.\n\nИдите.'));
    assert.ok(calls[2].input.includes('Next.\n\nLast.'));
    assert.equal(msg.extra.display_text, 'Иди.\n\nИдите.\n\nДальше.\n\nКонец.');
    assert.equal(classes.size, 0);
});

test('a complete non-streamed response translates once and the settings reset restores the default prompt', async t => {
    const { msg, calls, clicks, emit } = await streamFixture(t, ['Дальше.\n\nКонец.']);
    translationEditSource.write('Custom edit prompt.');
    clicks['#em_prompt_reset']();
    assert.equal(translationEditSource.read(), edited);
    msg.mes = 'Next.\n\nLast.';
    emit('MESSAGE_RECEIVED', 0);
    await tick();
    assert.equal(calls.length, 1);
    assert.ok(calls[0].system.includes(edited));
    assert.equal(msg.extra.display_text, 'Дальше.\n\nКонец.');
});

test('a failed live paragraph keeps the complete original, releases the veil and never retries the entire response', async t => {
    const { msg, calls, errors, emit, classes } = await streamFixture(t, [{ content: 'Даль...', finish_reason: 'length' }]);
    t.mock.method(console, 'error', () => {});
    msg.mes = 'Next.\n\nLast.';
    emit('STREAM_TOKEN_RECEIVED', msg.mes);
    await tick();
    emit('MESSAGE_RECEIVED', 0);
    await tick();
    assert.equal(calls.length, 1);
    assert.equal(errors.length, 1);
    assert.equal(classes.size, 0);
    assert.equal(msg.extra?.display_text, undefined);
    assert.equal(msg.mes, 'Next.\n\nLast.');
});

test('inline speaker tags preserve who speaks and who had the numbered clue', () => {
    const source = '<!--actor A--> "Room 12." <!--actor B--> "Go!"\n<!--elapsed:15-->';
    const masked = maskDisplay(source);
    assert.equal(restoreDisplay(masked, '⟦0⟧\n«Комната 12.» ⟦1⟧ «Иди!»'), '<!--actor A--> «Комната 12.» <!--actor B--> «Иди!»\n<!--elapsed:15-->');
    assert.equal(restoreDisplay(masked, '⟦0⟧ «Комната 12.» «Иди!» ⟦1⟧'), null);
    assert.equal(restoreDisplay(masked, '⟦0⟧ «Комната.» ⟦1⟧ «Иди в 12!»'), null);
});

test('a replaced swipe record with the same id and text is protected from a late request', async t => {
    let finish;
    const pending = new Promise(done => { finish = done; });
    const { msg } = provider(t, 'Wait.', [pending]);
    const old = translateForDisplay(0);
    msg.extra = { display_text: 'Новый вариант.' };
    finish('Старый вариант.');
    assert.equal(await old, false);
    assert.equal(msg.extra.display_text, 'Новый вариант.');
});

test('a streaming delimiter removed by final cleanup does not force a second request', async t => {
    const { msg, calls, emit } = await streamFixture(t, ['Готово.']);
    msg.mes = 'Done.\n\n';
    emit('STREAM_TOKEN_RECEIVED', msg.mes);
    await tick();
    msg.mes = 'Done.';
    emit('MESSAGE_RECEIVED', 0);
    await tick();
    assert.equal(calls.length, 1);
    assert.equal(msg.extra.display_text, 'Готово.');
});

test('disabling automatic translation during the request preserves the latest text and explicit controls', async t => {
    let finish;
    const pending = new Promise(done => { finish = done; });
    const { msg, emit, classes } = await streamFixture(t, [pending, 'Дальше.']);
    msg.mes = 'Next.';
    emit('MESSAGE_RECEIVED', 0);
    settings().translateIncoming = false;
    finish('Подождите.');
    await tick();
    assert.equal(msg.extra.display_text, undefined);
    assert.equal(classes.size, 0);
    await toggleTranslation(0);
    assert.equal(msg.extra.display_text, 'Дальше.');
});

test('five paragraphs preserve actors, timestamps, ordinal words, short replies, colour and a foreign line in one pass', async t => {
    const source = [
        '<!--actor --> *At 17.30, without warning, the lock at the 2nd gate clicked with a soft click.*',
        '<!--actor Mara--> <font color="#ab5312">"Wait!"</font>',
        '<!--actor Lev--> “Mara, you said 17:35.”',
        '<!--actor Mara--> "No."',
        '<!--actor --> *Lev checked rooms 3-5. A voice whispered,* <span lang="de">Bleib hier.</span>',
        '<!--elapsed:15-->',
    ].join('\n\n');
    const output = [
        '⟦0⟧ *В 17:30 у второй калитки вдруг тихо щёлкнул замок.*',
        '⟦1⟧ — Стой!',
        '⟦2⟧ «Мара, ты сказала 17.35».',
        '⟦3⟧\nНет.',
        '⟦4⟧ *Лев проверил комнаты 3–5. Кто-то прошептал,* ⟦5⟧',
    ].join('\n');
    const { msg, calls } = provider(t, source, [output]);
    assert.ok(await translateForDisplay(0));
    assert.equal(calls.length, 1);
    assert.equal(calls[0].system, DEFAULT_PROMPTS.translator_system + '\n\n' + edited);
    assert.equal(msg.mes, source);
    assert.equal(msg.extra.display_text, [
        '<!--actor --> *В 17:30 у второй калитки вдруг тихо щёлкнул замок.*',
        '<!--actor Mara--> <font color="#ab5312">— Стой!</font>',
        '<!--actor Lev--> «Мара, ты сказала 17.35».',
        '<!--actor Mara--> «Нет.»',
        '<!--actor --> *Лев проверил комнаты 3–5. Кто-то прошептал,* <span lang="de">Bleib hier.</span>',
        '<!--elapsed:15-->',
    ].join('\n\n'));
    const masked = maskDisplay(source);
    for (const bad of [output.replace('17:30', '17:31'), output.replace('второй', 'третьей'), output.replace('3–5', '3–6')]) {
        assert.equal(restoreDisplay(masked, bad), null);
    }
});

test('Russian dialogue after narration can start with a dash without losing a voice or time', () => {
    const source = maskDisplay('Vera tapped the glass. "Look at 06:40."');
    const translation = 'Вера постучала по стеклу. — Смотри на 06:40.';
    assert.equal(restoreDisplay(source, translation), translation);
    for (const bad of ['Вера постучала по стеклу в 06:40.', 'Вера постучала. — 06:40', translation.replace('06:40', '07:40')]) {
        assert.equal(restoreDisplay(source, bad), null);
    }
    assert.equal(restoreDisplay(maskDisplay('She said. "Wait!" "I mean it!"'), 'Она сказала. — Стой!'), null);
    assert.equal(restoreDisplay(maskDisplay('She said. <font color="#abc">"Wait!"</font>'), 'Она сказала. — Стой!'), null);
});

test('a single actor can resume direct speech after an attribution in a Russian translation', () => {
    const source = maskDisplay('"Just you," whispered Ilya. "Leave bag 12 here."');
    const reply = 'Только вы, — прошептал Илья. — Оставьте сумку 12 здесь.';
    for (const passage of ['— ' + reply, '«' + reply + '»']) {
        assert.equal(restoreDisplay(source, passage), passage);
    }
    const mixed = maskDisplay('He leaned in. "Just you," whispered Ilya. "Leave bag 12 here."');
    assert.equal(restoreDisplay(mixed, '— ' + reply), null);
    for (const passage of ['Он наклонился. — ' + reply, 'Он наклонился. «' + reply + '»', 'Он наклонился. «' + reply.slice(0, -1) + '».']) {
        assert.equal(restoreDisplay(mixed, passage), passage);
    }
    for (const bad of ['— Сумка 12, — прошептал Илья.', '— Вы — номер 12 — в очереди.', '— ' + reply.replace('12', '13')]) {
        assert.equal(restoreDisplay(source, bad), null);
    }
    const actors = maskDisplay('<!--actor A--> "Wait!" <!--actor B--> "Go!"');
    assert.equal(restoreDisplay(actors, '⟦0⟧ — Стой! — сказал он. — Беги! ⟦1⟧'), null);
});

test('different quotation conventions and number punctuation are accepted without silently changing codes or signs', () => {
    for (const [source, translated] of [
        ['"Yes!"', '— Да!'], ['— Run!', '«Беги!»'], ["'Fox?'", '«Лиса?»'], ['2nd floor', 'Второй этаж'],
        ['Wait until 07:30.', 'Жди до 7.30.'], ['It costs 5.2.', 'Цена 5,2.'], ['The score was -3.', 'Счёт −3.'],
    ]) assert.ok(restoreDisplay(maskDisplay(source), translated), source);
    assert.equal(restoreDisplay(maskDisplay('Code 007.'), 'Код 7.'), null);
    assert.equal(restoreDisplay(maskDisplay('The score was -1.'), 'Счёт неизвестен.'), null);
    assert.equal(restoreDisplay(maskDisplay('The score was -3.'), 'Счёт 3.'), null);
});

test('only an unambiguous whole-line wrapper can be repaired, never the missing middle of a conversation', () => {
    const source = '<!--actor Mara--> *She turned.*\n\n<!--actor Lev--> <font color="#ab5312">"Wait!"</font>';
    assert.equal(restoreDisplay(maskDisplay(source), '⟦0⟧ Она обернулась.\n⟦1⟧ <font color="#abc">Постой!</font>'),
        '<!--actor Mara--> *Она обернулась.*\n\n<!--actor Lev--> <font color="#ab5312">«Постой!»</font>');
    assert.equal(restoreDisplay(maskDisplay('<!--actor A--> "0?"'), '⟦0⟧ 0?'), '<!--actor A--> "0?"');
    assert.equal(restoreDisplay(maskDisplay('Tea costs 5.20.'), 'Чай стоит 5,20.'), 'Чай стоит 5,20.');
    assert.equal(restoreDisplay(maskDisplay('He left. <!--actor B--> "Wait!"'), 'Он ушёл. «Стой!»'), null);
});

test('a preview rendering failure preserves the translated prefix without sending it a second time', async t => {
    const { msg, calls, emit } = await streamFixture(t, ['Готово.', 'Дальше.\n\nКонец.']);
    msg.mes = 'Done.\n\nNext.\n\nLast.';
    t.mock.method(console, 'warn', () => {});
    const original = globalThis.$;
    globalThis.$ = () => { throw new Error('render failed'); };
    emit('STREAM_TOKEN_RECEIVED', msg.mes);
    await tick();
    globalThis.$ = original;
    assert.equal(calls.length, 1);
    emit('MESSAGE_RECEIVED', 0);
    await tick();
    assert.equal(calls.length, 2);
    assert.ok(calls[1].input.includes('<text>\nNext.\n\nLast.\n</text>'));
    assert.equal(msg.extra.display_text, 'Готово.\n\nДальше.\n\nКонец.');
});

test('a spaced HUD tracker stays literal even if its standalone marker was omitted', () => {
    const tracker = '[ 🕐 17:30 | 📍 Dock | 🌤 Clear ]';
    const masked = maskDisplay(tracker + '\n<!--actor Jo--> "Run!"');
    assert.equal(masked.masked, '⟦0⟧\n⟦1⟧ "Run!"');
    assert.equal(restoreDisplay(masked, '⟦1⟧ «Беги!»'), tracker + '\n<!--actor Jo--> «Беги!»');
});

test('a late display translation leaves the open message editor intact and repaint on cancel restores the cache', async t => {
    const { c, msg, calls, emit } = await streamFixture(t, ['Стой.']);
    msg.mes = 'Wait.';
    let editing = true;
    const painted = [];
    globalThis.document.getElementById = id => id === 'curEditTextarea' && editing
        ? { closest: () => ({ getAttribute: () => '0' }) } : null;
    c.updateMessageBlock = (id, message) => painted.push(message.extra.display_text || message.mes);
    await translateForDisplay(0);
    assert.deepEqual(painted, []);
    editing = false;
    emit('MESSAGE_UPDATED', 0);
    await tick();
    assert.deepEqual(painted, ['Стой.']);
    assert.equal(calls.length, 1);
});

test('ST writes raw text on edit cancellation even when display_text already matches the saved translation', async t => {
    const { c, msg, calls, emit } = await streamFixture(t, ['Стой.']);
    msg.mes = 'Wait.';
    await translateForDisplay(0);
    let shown = msg.mes;
    c.updateMessageBlock = (_, m) => { shown = m.extra.display_text || m.mes; };
    emit('MESSAGE_UPDATED', 0);
    await tick();
    assert.equal(shown, 'Стой.');
    await toggleTranslation(0);
    emit('MESSAGE_UPDATED', 0);
    await tick();
    assert.equal(shown, 'Wait.');
    assert.equal(calls.length, 1);
});

test('a system message between the OOC question and its reply cannot trigger story editing or automatic critique', async t => {
    const { c, msg, calls, emit } = await streamFixture(t, ['Из-за дождя.', 'OK']);
    Object.assign(settings(), { enabled: true, replyCheck: 'auto', helperProfile: 'fixture' });
    c.chatMetadata.elephant_memory = { state: 'Rain.' };
    c.chat.unshift({ is_user: true, mes: '(OOC: why did they leave?)' }, { is_system: true, mes: 'A receipt.' });
    msg.mes = 'Because of rain.';
    emit('MESSAGE_RECEIVED', 2);
    await tick();
    assert.equal(msg.extra.display_text, 'Из-за дождя.');
    assert.equal(calls.length, 1);
    assert.ok(!calls[0].system.includes(edited));
});

test('the incoming translator receives visible story, never hidden drafts or stale display text from other messages', async t => {
    const source = '<analysis>Private answer</analysis>Wait.';
    const { msg, c, calls } = provider(t, source, ['Стой.']);
    c.chat.unshift(
        { mes: '<reasoning>Private note</reasoning>Look.', extra: { display_text: 'Старая ветка', em_tr: { src: 'changed', text: 'Старая ветка' } } },
        { mes: 'Listen.', extra: { display_text: 'Скрытый перевод', em_tr: { hidden: true, text: 'Скрытый перевод' } } },
    );
    t.mock.method(console, 'error', () => {});
    await translateForDisplay(2);
    assert.doesNotMatch(calls[0].input, /Private|Старая ветка|Скрытый перевод/);
    assert.match(calls[0].input, /Look\./);
    assert.equal(msg.extra.display_text, 'Стой.');
    assert.equal(msg.mes, source);
});

test('old private facts and their paraphrased translations stay out of translator context, current disclosures stay visible', async t => {
    const { c, calls, msg } = provider(t, 'I can tell you. The pin is 7261.', ['Могу сказать. Код 7261.']);
    const state = { secrets: [{ fact: 'Секретный код', literals: ['The pin is 7261'] }] };
    c.chatMetadata.elephant_memory = { state: 'Секретный код. The lock broke.' };
    c.chat.unshift({ mes: 'The pin is 7261.', extra: { display_text: 'Четыре заветные цифры.', elephant_game: { state } } });
    await translateForDisplay(1);
    assert.match(calls[0].input, /The lock broke/);
    assert.match(calls[0].input, /<text>\nI can tell you. The pin is 7261./);
    assert.doesNotMatch(calls[0].input.split('<text>')[0], /Секретный код|Четыре заветные|7261/);
    assert.equal(msg.extra.display_text, 'Могу сказать. Код 7261.');
});

test('combat and intimacy mode still use raw game evidence and the same numbered voice rows after editing', async t => {
    const source = '[ 🕐 17:30 | 📍 Dock | 🌤 Clear ]\n<!--actor Rina--> <font color="#ab5312">"Wait!"</font>\n\n<!--actor Jo--> "Run!"\n\n<!--actor --> *The door clicked shut with a click.*\n<!--elapsed:15-->';
    const output = '⟦0⟧\n⟦1⟧ «Подожди!»\n⟦2⟧ «Беги!»\n⟦3⟧ *Дверь щёлкнула и закрылась.*\n⟦4⟧';
    const { msg } = provider(t, source, [output, output]);
    for (const kind of ['combat', 'nsfw']) {
        const state = { enc: { kind, partner: 'Jo' } };
        msg.extra = { elephant_game: { state, direction: { hash: hashText(source), cast: ['Rina', 'Jo', ''] } } };
        const before = structuredClone(msg.extra.elephant_game);
        assert.ok(await translateForDisplay(0));
        const display = msg.extra.display_text;
        assert.deepEqual(msg.extra.elephant_game, before);
        assert.equal(msg.mes, source);
        assert.deepEqual(numberedLines(display).match(/\[\d+\]/g), numberedLines(source).match(/\[\d+\]/g));
        assert.match(numberedLines(display), /\[2\]\s+«Беги!»/);
        assert.match(display, /<font color="#ab5312">«Подожди!»<\/font>/);
        const voices = voiceIndex({}, source);
        const actors = [...display.matchAll(/<!--actor\b([^<>]*?)-->/g)].map(([, marker]) =>
            identify('line', '', marker.trim(), 'unknown', voices));
        assert.deepEqual(actors, ['Rina', 'Jo', '']);
    }
});

test('hidden reasoning cannot be streamed as a paragraph or disable editing by containing a list', async t => {
    const { msg, calls, emit } = await streamFixture(t, ['⟦0⟧ «Подожди!»', 'Пора.']);
    msg.mes = '<analysis>Private.\n\n1. A list.';
    emit('STREAM_TOKEN_RECEIVED', msg.mes);
    await tick();
    assert.equal(calls.length, 0);
    msg.mes += '</analysis><!--actor Jo--> "Wait!"\n\nTime.';
    emit('STREAM_TOKEN_RECEIVED', msg.mes);
    await tick();
    emit('MESSAGE_RECEIVED', 0);
    await tick();
    assert.equal(calls.length, 2);
    for (const call of calls) {
        assert.doesNotMatch(call.input, /Private|A list/);
        assert.ok(call.system.includes(edited));
    }
    assert.equal(msg.extra.display_text, '<!--actor Jo--> «Подожди!»\n\nПора.');
});

test('a literal code sample containing a draft tag remains intact and is invisible to the translator', async t => {
    const sample = '<code>&lt;test&gt;<analysis>placeholder</analysis></code>';
    const { calls, msg } = provider(t, 'Sample: ' + sample, ['Пример: ⟦0⟧']);
    await translateForDisplay(0);
    assert.doesNotMatch(calls[0].input, /placeholder/);
    assert.equal(msg.extra.display_text, 'Пример: ' + sample);
});

test('a valid hidden OOC original exempts its reply, but an edited prior message discards stale OOC metadata', () => {
    const previous = { is_user: true, mes: 'Explain.', extra: { em_tr: { hidden: true, src: hashText('Explain.'), text: 'OOC: почему?' } } };
    assert.equal(isStory('I will explain.', previous), false);
    previous.mes = 'Open the door.';
    assert.equal(isStory('The door opens.', previous), true);
});

test('recaps do not reintroduce a sealed fact from an old scene, state card or model draft', async t => {
    const { c, calls, msg } = provider(t, '<reasoning>Hidden draft</reasoning>Look.', ['Мы у двери.']);
    settings().helperProfile = 'fixture';
    c.callGenericPopup = async () => {};
    msg.extra = { elephant_game: { state: { secrets: [{ fact: 'Секретный код', literals: ['The pin is 7261'] }] } } };
    c.chatMetadata.elephant_memory = { state: 'Секретный код. The lock broke.', scenes: [{ text: 'The pin is 7261.' }] };
    assert.equal(await showRecap(), 'Мы у двери.');
    assert.match(calls[0].input, /The lock broke/);
    assert.doesNotMatch(calls[0].input, /Секретный код|Hidden draft|7261/);
});

test('switching editing style cannot charge for a second translation of the same OOC reply', async t => {
    const { c, msg, calls } = provider(t, 'Because of rain.', ['Из-за дождя.', 'Дождь.']);
    c.chat.unshift({ is_user: true, mes: 'OOC: why?' });
    await translateForDisplay(1);
    await toggleTranslation(1);
    settings().translateEdit = false;
    await toggleTranslation(1);
    assert.equal(calls.length, 1);
    assert.equal(msg.extra.display_text, 'Из-за дождя.');
});

test('markup cannot expose a previously private line through its translated paraphrase', async t => {
    const { c, calls } = provider(t, 'Rain.', ['Дождь.']);
    const state = { secrets: [{ fact: 'Секретный код', literals: ['The pin is 7261'] }] };
    c.chat.unshift({ mes: 'The **pin** is <b>7261</b>.', extra: { display_text: 'Скрытый пересказ.', elephant_game: { state } } });
    await translateForDisplay(1);
    assert.doesNotMatch(calls[0].input, /7261|Скрытый пересказ/);
});

test('incomplete old privacy metadata omits optional context without blocking the current visible text', async t => {
    const { c, msg, calls } = provider(t, 'Rain.', ['Дождь.']);
    t.mock.method(console, 'error', () => {});
    const state = { secrets: [{ fact: 'Секретный код' }] };
    c.chat.unshift({ mes: 'Old private note.', extra: { elephant_game: { state } } });
    assert.ok(await translateForDisplay(1));
    assert.equal(msg.extra.display_text, 'Дождь.');
    assert.doesNotMatch(calls[0].input, /Old private/);
});

test('draft blocks in the provider response do not discard a complete translation or reach the player', async t => {
    const { msg, calls } = provider(t, 'Quiet.', ['<analysis>Private model scratchpad</analysis>\n\nТихо.']);
    t.mock.method(console, 'error', () => {});
    assert.ok(await translateForDisplay(0));
    assert.equal(calls.length, 1);
    assert.equal(msg.extra.display_text, 'Тихо.');
});

test('the first answer has the same privacy filter when the only snapshot is the game opening', async t => {
    const { c, calls } = provider(t, 'Quiet.', ['Тихо.']);
    c.chatMetadata.elephant_game = { initial: { secrets: [{ fact: 'Секрет', literals: ['The password'] }] } };
    c.chatMetadata.elephant_memory = { state: 'The password. Rain.' };
    assert.ok(await translateForDisplay(0));
    assert.doesNotMatch(calls[0].input, /The password/);
    assert.match(calls[0].input, /Rain/);
});

test('an emphasis tag cannot circumvent privacy in the recap input or popup output', async t => {
    const { c, calls, msg } = provider(t, 'The **pin** is <b>7261</b>. Thunder.', ['**Секретный** код. Гремит гром.']);
    settings().helperProfile = 'fixture';
    c.callGenericPopup = async () => {};
    msg.extra = { elephant_game: { state: { secrets: [{ fact: 'Секретный код', literals: ['The pin is 7261'] }] } } };
    c.chatMetadata.elephant_memory = { state: 'Секретный *код*. The lock broke.' };
    const summary = await showRecap();
    assert.match(calls[0].input, /Thunder/);
    assert.doesNotMatch(calls[0].input, /Секретный|7261/);
    assert.match(summary, /Гремит гром/);
    assert.doesNotMatch(summary, /Секретный|private detail withheld/);
});

test('a late translation cannot disclose another private fact merely because the source disclosed one fact', async t => {
    let finish;
    const pending = new Promise(done => { finish = done; });
    const { msg, calls } = provider(t, 'The gate is locked.', [pending, 'Ворота заперты.']);
    t.mock.method(console, 'error', () => {});
    const first = translateForDisplay(0);
    msg.extra.elephant_game = { state: { secrets: [
        { fact: 'Ворота заперты', literals: ['The gate is locked'] },
        { fact: 'Ключ под мостом', literals: ['The key is under the bridge'] },
    ] } };
    finish('Ворота заперты. Кл\u200Bюч под мостом.');
    assert.equal(await first, false);
    assert.equal(calls.length, 1);
    assert.equal(msg.extra.display_text, undefined);
    assert.ok(await translateForDisplay(0, { force: true }));
    assert.equal(msg.extra.display_text, 'Ворота заперты.');
    assert.equal(msg.mes, 'The gate is locked.');
});

test('first-speaker colour declarations and hidden story seeds survive omitted boundary markers without disclosure', async t => {
    const voice = '<!--voice Mara=#abcdef-->';
    const seed = '<!-- FORESHADOW: a future twist -->';
    const src = voice + '\n<!--actor Mara--> <font color=#abcdef>"Wait!"</font>\n' + seed;
    const { calls, msg } = provider(t, src, ['⟦1⟧ «Стой!»']);
    t.mock.method(console, 'error', () => {});
    assert.ok(await translateForDisplay(0));
    assert.equal(msg.extra.display_text, src.replace('"Wait!"', '«Стой!»'));
    assert.equal(voiceIndex({}, msg.extra.display_text).colors.get('abcdef'), 'Mara');
    assert.doesNotMatch(calls[0].input, /future twist|abcdef-->/);
});

test('hidden seeds do not become public events in a recap, while actor attribution and visible observations remain', async t => {
    const { c, calls, msg } = provider(t, '<!--actor Mara--> A bell. <!-- FORESHADOW: a future twist -->', ['Звонок.']);
    settings().helperProfile = 'fixture';
    c.callGenericPopup = async () => {};
    c.chatMetadata.elephant_memory = { state: '<!--private note-->A bell.' };
    assert.equal(await showRecap(), 'Звонок.');
    assert.match(calls[0].input, /actor Mara/);
    assert.doesNotMatch(calls[0].input, /future twist|private note/);
    assert.match(msg.mes, /future twist/);
});

test('visible VTK labels are translated literally and omitted standalone document boundaries are restored', async t => {
    const source = '<!-- VTK_START -->\n<div>Ticket 52</div>\n<!-- VTK_END -->';
    const { msg, calls } = provider(t, source, ['<div>Билет 52</div>']);
    assert.ok(await translateForDisplay(0));
    assert.equal(msg.extra.display_text, source.replace('Ticket', 'Билет'));
    assert.equal(msg.mes, source);
    assert.ok(!calls[0].system.includes(edited));
    assert.equal(calls.length, 1);
});
