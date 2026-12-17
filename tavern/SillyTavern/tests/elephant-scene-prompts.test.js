import test from 'node:test';
import assert from 'node:assert/strict';
import * as P from '../public/scripts/elephant/game/prompts.js';
import * as E from '../public/scripts/elephant/game/engine.js';
import * as X from '../public/scripts/elephant/game/encounter.js';
import * as ST from '../public/scripts/elephant/game/status.js';
import { _test } from '../public/scripts/elephant/game/prompts-ui.js';
import { prepareRestore } from '../public/scripts/elephant/ooc/backup.js';

test('tone overrides reach narrator and helper independently', t => {
    t.after(() => P.setOverrides({}));
    const state = E.newState({ eroge: true });
    const input = { state, user: 'Ира', char: 'Ли', reply: 'Да', userText: 'Привет' };
    P.setOverrides({ eroge_direction: 'VOICE {{user}}', eroge_helper: 'STYLE_MARK' });
    assert.match(E.narratorBlock(state, { userName: input.user }), /VOICE Ира/);
    assert.match(E.refereePrompt(input), /STYLE_MARK/);
    assert.match(E.extractorPrompt(input), /STYLE_MARK/);
    state.eroge = false;
    assert.doesNotMatch(E.narratorBlock(state), /VOICE/);
    assert.doesNotMatch(E.refereePrompt(input), /STYLE_MARK/);
});

test('round guidance can be disabled without losing the roll or changing ability duration', t => {
    t.after(() => P.setOverrides({}));
    const state = X.startEncounter(E.newState(), { kind: 'nsfw', partner: 'Ли' });
    state.enc.lastRound = { round: 1, turn: state.turn, option: { en: 'Pause' }, outcome: 'fail', notes: [], effect: 'nothing' };
    ST.addAbility(state, 'shift', { left: 2 });
    P.setOverrides({ scene_stop: 'STOP_MARK', scene_reaction: 'REACT_MARK', ability_shift: 'SHIFT_MARK' });
    const block = X.encounterBlock(state);
    for (const mark of ['STOP_MARK', 'REACT_MARK', 'SHIFT_MARK']) assert.ok(block.includes(mark), mark);
    P.setOverrides({ scene_stop: '', scene_reaction: '  ' });
    const updated = X.encounterBlock(state);
    assert.doesNotMatch(updated, /STOP_MARK|REACT_MARK|SHIFT_MARK/);
    assert.match(updated, /THIS ROUND/);
    assert.equal(ST.listOf(state)[0].left, 2);
});

test('an optional block can be disabled in a proposal and restored from backup', async t => {
    t.after(() => _test.setDeps(null));
    const id = 'scene_initiative';
    const old = P.defaultText(id);
    _test.setDeps({ stageSettings: () => ({}), S: () => ({}), callHelper: async () => JSON.stringify({ changes: [{ id, what: 'Disable', disable: true }] }) });
    const proposal = await _test.aiEdit('Выключи инициативу');
    assert.equal(proposal.changes[0].after, '');
    assert.equal(P.textOf(id), old);
    assert.deepEqual(P.missingVars(id, ''), []);
    const edit = { old, value: '' };
    assert.equal(prepareRestore(edit, old, false, P.varsOf, P.optionalTone(id)).status, 'restore');
    assert.equal(prepareRestore(edit, old, false, P.varsOf, P.optionalTone('referee')).status, 'incompatible');
});

test('structured helper separates reasoning from final JSON and supplies the editable format', async t => {
    const { callHelper } = await import('../public/scripts/elephant/stage/helper.js');
    const before = globalThis.SillyTavern;
    t.after(() => { if (before) globalThis.SillyTavern = before; else delete globalThis.SillyTavern; });
    globalThis.SillyTavern = { getContext: () => ({ generateRaw: async ({ prompt }) => {
        assert.ok(prompt[0].content.includes(P.render('helper_json')));
        return '<think>{"incorrect":true}</think>{"npcs":[]}';
    } }) };
    const text = await callHelper({ allowMainModel: true }, 'tracker', 'scene', 500, { json: true });
    assert.deepEqual(JSON.parse(text), { npcs: [] });
});
