import assert from 'node:assert/strict';
import test from 'node:test';
import { actorLines, lineHints, explicitBeat } from '../public/scripts/elephant/voices/delivery.js';
import { castHints, numberedLines } from '../public/scripts/elephant/voices/direction.js';
import { maskDisplay, restoreDisplay } from '../public/scripts/elephant/memory/editing.js';
import { visibleText } from '../public/scripts/elephant/stage/visible.js';
import { defaultText } from '../public/scripts/elephant/game/prompts.js';

const dialogue = '<!--actor Vera|whisper--> "Run."\n\n<!--actor --> The gate opens.\n\n<!--actor Mark|shout--> "Stop!"';

test('speaker hints carry delivery separately from visible dialogue and tracker evidence', () => {
    const rows = actorLines(dialogue);
    assert.deepEqual(rows, [{ name:'Vera', fx:'whisper' }, { name:'', fx:'' }, { name:'Mark', fx:'shout' }]);
    assert.deepEqual(lineHints(dialogue), [[1,'Vera','whisper'], [3,'Mark','shout']]);
    assert.match(castHints(dialogue, {}), /\[3,"Mark","shout"\]/);
    assert.equal(castHints(dialogue, { separateVoices:false }), '');
    assert.equal(castHints('Ordinary narration.', {}), '');
    const inline = '<!--actor A-->Hi. <!--actor B|whisper-->Bye.';
    assert.equal(numberedLines(inline), '[1] Hi.\n[2] Bye.');
    assert.deepEqual(lineHints(inline), [[1,'A',''],[2,'B','whisper']]);
    assert.doesNotMatch(numberedLines(dialogue), /actor|Vera|Mark|whisper|shout/);
    assert.equal(visibleText(dialogue), '"Run."\n\n The gate opens.\n\n "Stop!"');
    assert.match(defaultText('voice_delivery'), /whisper/);
});

test('translation preserves delivery and actor boundaries including a lost leading placeholder', () => {
    const translation = restoreDisplay(maskDisplay(dialogue), '«Беги».\n⟦1⟧ Ворота открываются.\n⟦2⟧ «Стой!»');
    assert.deepEqual(actorLines(translation), actorLines(dialogue));
    assert.equal(restoreDisplay(maskDisplay(dialogue), '⟦2⟧ «Беги».\n⟦1⟧ Ворота открываются.\n⟦0⟧ «Стой!»'), null);
});

test('legacy comments, marker-only lines, inline changes and untrusted delivery values', () => {
    const text = '<think><!--actor Secret|whisper-->test</think>\n[🕐 1:15]\n<!--actor Jo-->\n"Hi"<!--actor Li | SHOUT--> "Hey!"<br><!--actor Ada|constructor--> What?';
    assert.deepEqual(lineHints(text), [[1,'Jo',''],[2,'Li','shout'],[3,'Ada','']]);
    assert.deepEqual(lineHints('<!--actor Eva!!|fear-->x\n<!--actor |shout-->y'), []);
    assert.deepEqual(lineHints('<!--actor A|fear-->\n<!--actor B--> x\nnext'), [[1,'B','']]);
    assert.deepEqual(lineHints('<!--actor A-->a\n'.repeat(61)), []);
});

test('an explicit cue wins over another voice tone, preserving physical reveals and proof', () => {
    const marks = actorLines(dialogue);
    assert.deepEqual(explicitBeat(null, marks), {index:0, fx:'whisper'});
    assert.deepEqual(explicitBeat({index:2,fx:'fear'},marks), {index:2, fx:'shout'});
    for (const fx of ['exposed','blackout','reveal']) {
        assert.deepEqual(explicitBeat({index:0,fx}, marks), {index:0,fx});
    }
});
