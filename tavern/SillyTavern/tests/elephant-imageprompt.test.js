import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareIllustration, extractPrompt, stylePrefixFor, styleNegative, PROMPT_TEMPLATES, fill } from '../public/scripts/elephant/stage/imageprompt.js';
import { render } from '../public/scripts/elephant/game/prompts.js';

const character = { name: 'Luna', exact: 'luna (night), night', dna: '1girl, white hair', look: '1boy, red hair', mode: 'auto' };
const build = (draft, opts) => prepareIllustration(draft, { ...character, ...opts });

test('an absent or transformed character cannot force the card tag on a secondary subject', () => {
    for (const identity of ['absent', 'altered']) {
        const out = build(`FRAME: pov\nIDENTITY: ${identity}\nSCENE: passenger\nPROMPT: safe, 1girl, luna (night), luna, purple hair`);
        assert.equal(out.prompt, 'safe, 1girl, purple hair');
    }
    assert.equal(build('FRAME: pov\nPROMPT: safe, 1boy').prompt, 'safe, 1boy');
});

test('visible character in a wide scene keeps exact identity and a wrapped staging sentence', () => {
    const out = build('FRAME: scene\n**IDENTITY:** present\nSCENE: in station\n**PROMPT:** safe, 1girl, luna, white hair, white hair, pov hands,\nOne character: she boards the train.\nNegative prompt: letters');
    assert.equal(out.mode, 'scene');
    assert.equal(out.prompt, 'safe, 1girl, luna (night), night, white hair, One character: she boards the train.');
});

test('automatic duo uses the player reference and excludes conflicting camera tags', () => {
    const draft = 'FRAME: duo\nIDENTITY: present\nPROMPT: safe, 1boy, 1girl, duo, solo, faceless male, pov hands, dancing';
    assert.doesNotMatch(build(draft).prompt, /solo|faceless|pov/);
    assert.equal(build(draft, { look: '' }).mode, 'pov');
});

test('planning fields alone never become a paid image prompt', () => {
    assert.throws(() => build('FRAME: pov\nIDENTITY: present\nSCENE: someone walking'));
    assert.equal(extractPrompt('<think>prompt: ignored</think>\nPROMPT: safe, street'), 'safe, street');
    assert.equal(extractPrompt('safe, clouds'), 'safe, clouds');
});

test('long prompts retain the complete subject placement sentence', () => {
    const tags = Array.from({ length: 90 }, (_, i) => 'detail ' + i);
    const tail = 'Two characters: white hair left, red hair right.';
    const out = build('FRAME: duo\nPROMPT: safe, ' + tags.join(', ') + ', ' + tail);
    assert.ok(out.prompt.endsWith(tail));
    assert.ok(out.prompt.split(/\s+/).length <= 120);
});

test('style does not impose sex or height and retains custom settings', () => {
    for (const style of ['csr', 'flat', 'bold', 'vivid', 'novel']) {
        assert.doesNotMatch(stylePrefixFor({ style }), /female|long legs|curvy/);
        assert.doesNotMatch(styleNegative({ style }), /petite|short/);
    }
    assert.match(stylePrefixFor({ style: 'novel' }), /visual novel cg/);
    assert.equal(stylePrefixFor({ style: 'custom', stylePrefix: 'ink', artist: 'test' }), 'ink, @test');
});

test('all framing templates support the editable shot direction', () => {
    for (const template of Object.values(PROMPT_TEMPLATES)) {
        const text = fill(template, { char: 'Luna', messages: 'train arrives' }) + render('image_direction', { char: 'Luna', aspect: 'wide' });
        assert.match(text, /train arrives/);
        assert.match(text, /wide illustration/);
        assert.match(text, /IDENTITY: present if Luna/);
        assert.doesNotMatch(text, /\{\{/);
    }
});

test('drafts cannot change the chosen camera, subject, or submitted prompt', () => {
    const draft = '<think>\nFRAME: duo\nIDENTITY: present\nPROMPT: wrong\n</think>';
    const out = build(draft + '\n**FRAME:** scene\nIDENTITY: absent\nPROMPT: safe, city');
    assert.deepEqual(out, { mode: 'scene', prompt: 'safe, city' });
    assert.throws(() => build('<analysis>\nPROMPT: unfinished'));
});

test('hidden and system messages do not displace story context in an illustration', async t => {
    const { recentMessages } = await import('../public/scripts/elephant/stage/helper.js');
    const before = globalThis.SillyTavern;
    t.after(() => { if (before) globalThis.SillyTavern = before; else delete globalThis.SillyTavern; });
    const chat = ['Ранее', '<think>скрыто</think>', '<analysis>черновик</analysis>Сейчас', 'Позже'].map(mes => ({ name: 'А', mes }));
    globalThis.SillyTavern = { getContext: () => ({ chat }) };
    assert.equal(recentMessages(2, 2), 'А: Ранее\n\nА: Сейчас');
});
