import test from 'node:test';
import assert from 'node:assert/strict';
import { RULES } from '../public/scripts/elephant/game/abilities.js';
import { spellSign, storySign } from '../public/scripts/elephant/game/flourish.js';

test('Each spell has an accent and resistance overrides the spell', () => {
    for (const key of Object.keys(RULES)) {
        assert.ok(spellSign(key, true), key);
        assert.equal(spellSign(key, false), 'fracture');
    }
});

test('A single accent prioritizes existing banners and imminent risk', () => {
    const notes = [{ kind: 'tier' }, { kind: 'risk', hit: true }];
    assert.deepEqual(storySign(notes, 'Дом', 'Лес'), ['warning']);
    assert.deepEqual(storySign([...notes, { kind: 'level' }], 'Дом', 'Лес'), []);
    assert.deepEqual(storySign([{ kind: 'route' }]), ['bond']);
    assert.deepEqual(storySign([{ kind: 'status', id: 'asleep' }]), ['moon']);
});

test('Location changes ignore whitespace and case', () => {
    assert.deepEqual(storySign([], 'Дом', 'Лес'), ['compass', 'Лес']);
    assert.deepEqual(storySign([], 'Дом', ' дом '), []);
    assert.deepEqual(storySign([], 'Дом', ''), []);
    assert.deepEqual(storySign([]), []);
});
