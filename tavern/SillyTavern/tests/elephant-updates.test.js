import test from 'node:test';
import assert from 'node:assert/strict';
import { updateView } from '../public/scripts/elephant/stage/updates.js';
import { cleanDirection } from '../public/scripts/elephant/voices/direction.js';

const version = { current:'0.1.96-dev', version:'0.1.97-dev', size:1000, downloaded:450 };

test('only an available release or a pending installation adds an update shortcut', () => {
    for (const status of ['checking','current','idle','downloading','verifying','error','constructor']) {
        const view = updateView({ ...version, status });
        assert.equal(view.notify, false);
        assert.notEqual(view.primary?.command, 'install');
    }
    const available = updateView({...version, status:'available'});
    assert.equal(available.notify, true);
    assert.equal(available.primary.command,'download');
});

test('updates allow cancellation and cannot interrupt a reply', () => {
    const progress = updateView({...version, status:'downloading'});
    assert.equal(progress.value, .45);
    assert.equal(progress.primary.command,'cancel');
    for (const status of ['ready','permission']) {
        assert.equal(updateView({...version,status},true).primary,null);
        assert.equal(updateView({...version,status}).primary.command,'install');
    }
    assert.equal(updateView({...version,status:'ready',message:'Отказ Android'}).detail, 'Отказ Android');
    assert.equal(updateView({...version,status:'error'}).primary.command,'check');
});

test('only a valid chime cue and verbatim focus reach the renderer', () => {
    const line = 'Дзинь. Лифт остановился.';
    const direction = cleanDirection({beat:1,fx:'chime',focus:'Дзинь'},line);
    assert.equal(direction.fx,'chime');
    assert.equal(direction.focus,'Дзинь');
    const invalid = cleanDirection({beat:1,fx:'unknown',focus:'гипноз'},line);
    assert.equal(invalid.fx,'');
    assert.equal(invalid.focus,'');
});
