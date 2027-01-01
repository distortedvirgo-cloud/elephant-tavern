import test from 'node:test';
import assert from 'node:assert/strict';
import { currentImage, lighting, messageKey, recalledScene, rememberScene, showBackdrop } from '../public/scripts/elephant/stage/environment.js';
import { ambientFor, heuristicScene, parseSceneJson, sceneEvents } from '../public/scripts/elephant/stage/scene.js';
import { bedFor } from '../public/scripts/elephant/stage/sound.js';
import { Effects } from '../public/scripts/elephant/stage/effects.js';
import { hashText } from '../public/scripts/elephant/memory/translate.js';

const harbor = { weather:'rain', location:'Набережная', indoor:false, mood:'noir', time:'night', intensity:0.6 };
const hall = { weather:'clear', location:'Зал ожидания', indoor:true, mood:'calm', time:'dawn', intensity:0.4 };

test('same place, same angle on return. No colour depends on literal prompt content', () => {
    const light = lighting(harbor);
    assert.deepEqual(light, lighting({ ...harbor, location:'  НАБЕРЕЖНАЯ. ', events:['fire'] }));
    assert.notDeepEqual(light, lighting({ ...harbor, location:'Улица' }));
    assert.notEqual(light.sunlight, lighting({ ...harbor, weather:'clear' }).sunlight);
    assert.notEqual(light.sunlight, lighting({ ...harbor, indoor:true }).sunlight);
    for (const key of ['constructor', '__proto__', null]) {
        const hostile = lighting({ location:'</div>', time:key, weather:key, clock:key });
        assert.match(hostile.sunlight, /^#[\da-f]{6}$/u);
        assert.match(hostile.airlight, /^#[\da-f]{6}$/u);
    }
});

test('world clock advances the lighting, explicit time can override the clock', () => {
    const morning = parseSceneJson('{"clock":"2025-01-01T10:42"}', harbor);
    assert.equal(morning.time, 'day');
    assert.deepEqual(lighting(morning), lighting({ ...morning, clock:'2025-01-01T10:59' }));
    const evening = parseSceneJson('{"clock":"2025-01-01T17:05"}', morning);
    assert.notDeepEqual(lighting(morning), lighting(evening));
    const special = parseSceneJson('{"time":"night","clock":"2025-01-01T17:07"}', evening);
    assert.equal(special.time, 'night');
    assert.deepEqual(lighting(special), lighting(harbor));
    assert.deepEqual(parseSceneJson('{"clock":"garbage"}', harbor).time, harbor.time);
});

test('weather does not follow a player indoors or get invented by a mood', () => {
    const inside = parseSceneJson('{"location":"Холл у площади"}', harbor);
    assert.equal(inside.indoor, true);
    assert.ok(!ambientFor(inside).includes('rain'));
    const outside = parseSceneJson('{"location":"Улица у театра"}', inside);
    assert.equal(outside.indoor, false);
    assert.deepEqual(ambientFor(outside), ['rain']);
    assert.equal(parseSceneJson('{"location":"Улица у театра","indoor":true}', inside).indoor, true);
    for (const mood of ['neon', 'frost', 'noir', 'gloom', 'wild']) {
        assert.ok(!ambientFor({ ...hall, mood }).some(id => ['rain','snow','leaves','ash'].includes(id)));
        assert.ok(!ambientFor({ ...harbor, weather:'clear', mood }).includes('rain'));
    }
    assert.equal(bedFor({ ...hall, mood:'frost' }), 'room');
    assert.equal(bedFor(harbor), 'rain');
    assert.deepEqual(ambientFor({ ...harbor, weather:'wind' }), ['wind']);
});

test('offline scenes can leave cover, return inside and clear the sky', () => {
    const exit = heuristicScene('Она вышла на улицу. Начался дождь.', hall);
    assert.equal(exit.indoor, false);
    assert.equal(exit.weather, 'rain');
    const enter = heuristicScene('Она вошла в тёмную комнату. Дождь прекратился.', exit);
    assert.equal(enter.indoor, true);
    assert.equal(enter.weather, 'clear');
    assert.equal(heuristicScene('He stepped outside.', hall).indoor, false);
    assert.equal(heuristicScene('She entered the library.', harbor).indoor, true);
    assert.equal(heuristicScene('Она не вышла на площадь.', hall).indoor, true);
    assert.equal(heuristicScene('Она вышла на площадь, а потом вошла в кафе.', hall).indoor, true);
    assert.equal(heuristicScene('Дождись меня. Громко щёлкнул замок.', hall).weather, 'clear');
});

test('private drafts, hidden markers and instructions do not trigger visible impacts', () => {
    assert.deepEqual(sceneEvents('<think>молния, взрыв</think><!--удар--> Выстрел!'), ['gunshot']);
    assert.deepEqual(sceneEvents('OOC: explosion\nБез взрыва. Она не ударила его.'), []);
    assert.deepEqual(sceneEvents('Он отвернулся. <thinking>выстрел'), []);
    assert.equal(parseSceneJson('<think>{"time":"day"}</think>{"time":"night"}').time, 'night');
});

test('swiping or deleting a scene restores its source, never retired events, art or an obsolete illustration', () => {
    const data = {};
    const chat = [{ mes:'Утро.' }];
    rememberScene(data, chat, 0, hall);
    chat.push({ mes:'Ливень.', swipe_id:0 });
    rememberScene(data, chat, 1, { ...harbor, events:['lightning'], direction:{ art:'unused' } });
    data.imageSource = messageKey(chat, 1);
    data.sceneImage = '/rain.png';
    assert.equal(currentImage(data, chat), '/rain.png');
    chat[1] = { mes:'Ливень.', swipe_id:1 };
    rememberScene(data, chat, 1, hall);
    assert.equal(currentImage(data, chat), '');
    assert.equal(recalledScene(data, chat, 1).location, hall.location);
    chat[1].swipe_id = 0;
    const returned = recalledScene(data, chat, 1);
    assert.equal(returned.location, harbor.location);
    assert.deepEqual(returned.events, []);
    assert.equal(returned.direction, undefined);
    chat[1].mes = 'Снова утро.';
    assert.equal(currentImage(data, chat), '');
    assert.equal(recalledScene(data, chat, 1).location, hall.location);
    chat.pop();
    assert.equal(recalledScene(data, chat, 0).location, hall.location);
    assert.equal(currentImage(data, chat), '');
    assert.equal(recalledScene({ scene:harbor }, chat, 0).location, harbor.location);
});

test('bounded history falls back to validated game snapshots', () => {
    const data = {};
    const chat = [];
    for (let id = 0; id < 30; id++) {
        chat.push({ mes:'x'.repeat(id) });
        rememberScene(data, chat, id, harbor);
    }
    assert.equal(data.frames.length, 12);
    chat.length = 5;
    const game = { active:true, initial:{ time:'2025-01-01T06:00', weather:'clear', location:'Кафе' } };
    chat[4].extra = { elephant_game:{ state:{ time:'2025-01-01T23:10', weather:'snow', location:'Парк' }, replyStamp:hashText(chat[4].mes) } };
    let restored = recalledScene(data, chat, 4, game);
    assert.deepEqual([restored.time,restored.weather,restored.indoor], ['night','snow',false]);
    chat[4].mes = 'Отредактировано';
    restored = recalledScene(data, chat, 4, game);
    assert.deepEqual([restored.time,restored.weather,restored.indoor], ['dawn','clear',true]);
});

test('backdrop dimmer updates without reloading. A late image cannot cover a newer chat', () => {
    const node = () => {
        const classes = new Set();
        return {
            classList:{ add:c => classes.add(c), remove:c => classes.delete(c), contains:c => classes.has(c) },
            style:{ setProperty(k,v) { this[k] = v; } },
            getAttribute(k) { return this[k]; },
            removeAttribute(k) { delete this[k]; },
        };
    };
    const a = node(), b = node(), bd = node();
    bd.querySelector = s => s.endsWith('-a') ? a : b;
    showBackdrop(bd, '/one.png', 0.6);
    a.onload();
    showBackdrop(bd, '/one.png', 0.3);
    assert.equal(bd.style['--et-bd-dim'], '0.3');
    assert.equal(b.src, undefined);
    showBackdrop(bd, '/two.png', 0.3);
    const late = b.onload;
    showBackdrop(bd, '/three.png', 0.3, true);
    late();
    assert.ok(!b.classList.contains('et-show'));
    a.onload();
    assert.equal(a.src, '/three.png');
    assert.ok(a.classList.contains('et-show'));
    showBackdrop(bd, '', 0.4);
    assert.ok(!bd.classList.contains('et-has-img'));
    assert.equal(a.src, undefined);
    assert.equal(b.src, undefined);
});

test('one frame loop, bounded particles and no hidden/reduced-motion rendering', t => {
    const queue = new Map(), listeners = new Map();
    const listen = (e,fn) => listeners.set(e,fn);
    let id = 0, resizes = 0, clears = 0;
    const brush = { createRadialGradient:() => ({addColorStop() {}}), fillRect() {}, drawImage() {},
        setTransform:() => resizes++, clearRect:() => clears++, beginPath() {}, arc() {}, fill() {},
        moveTo() {}, lineTo() {}, stroke() {},
    };
    const canvas = { getContext:() => brush };
    const motion = { matches:false, addEventListener:listen };
    const stubs = {
        document:{ createElement:() => canvas, addEventListener:listen, hidden:false },
        window:{ devicePixelRatio:3, innerWidth:390, innerHeight:844, addEventListener:listen, matchMedia:() => motion },
        requestAnimationFrame:fn => { queue.set(++id,fn); return id; },
        cancelAnimationFrame:n => queue.delete(n),
    };
    for (const [k,v] of Object.entries(stubs)) {
        const before = Object.getOwnPropertyDescriptor(globalThis, k);
        Object.defineProperty(globalThis, k, { value:v, configurable:true });
        t.after(() => before ? Object.defineProperty(globalThis,k,before) : delete globalThis[k]);
    }
    const effects = new Effects();
    effects.mount({ appendChild() {} });
    effects.resize();
    assert.equal(resizes, 1);
    effects.setAmbient(['rain','rain','__proto__','constructor'], 0.1);
    assert.equal(effects.particles.length, 9);
    const first = effects.particles[0];
    effects.setAmbient(['rain'], 1);
    assert.equal(effects.particles[0], first);
    assert.equal(effects.particles.length, 90);
    for (let i = 0; i < 40; i++) {
        effects.setAmbient(i % 2 ? ['storm','snow'] : ['blizzard','rain'], 1.5);
        effects.burst('sparks');
    }
    assert.ok(effects.particles.length <= 180);
    assert.ok(effects.bursts.length <= 90);
    assert.equal(queue.size, 1);
    document.hidden = true;
    listeners.get('visibilitychange')();
    effects.burst('magic');
    assert.equal(queue.size + effects.bursts.length, 0);
    document.hidden = false;
    listeners.get('visibilitychange')();
    assert.equal(queue.size, 1);
    motion.matches = true;
    listeners.get('change')();
    assert.equal(queue.size, 0);
    motion.matches = false;
    listeners.get('change')();
    const advance = ms => {
        const [ticket, draw] = queue.entries().next().value;
        queue.delete(ticket);
        draw(effects.last + ms);
    };
    const clearCount = clears;
    advance(10);
    assert.equal(clears, clearCount);
    advance(34);
    assert.equal(clears, clearCount + 1);
    effects.clear();
    effects.setAmbient('wind');
    const streak = effects.spawn('wind', false);
    assert.ok(streak.x < 0 && streak.y >= 0);
    listeners.get('freeze')({ type:'freeze' });
    assert.equal(queue.size, 0);
    listeners.get('resume')({ type:'resume' });
    assert.equal(queue.size, 1);
    effects.setEnabled(false);
    assert.equal(queue.size + effects.particles.length, 0);

    // MediaQueryList in older WebViews exposes only addListener().
    const legacy = { matches:true, addListener:fn => listeners.set('legacy',fn) };
    window.matchMedia = () => legacy;
    const fallback = new Effects();
    fallback.mount({ appendChild() {} });
    fallback.setAmbient('rain');
    assert.equal(queue.size, 0);
    legacy.matches = false;
    listeners.get('legacy')(legacy);
    assert.equal(queue.size, 1);
    fallback.clear();
});

test('muting or leaving the app retires ambient timers, resume uses only the latest scene', async t => {
    const sound = await import('../public/scripts/elephant/stage/sound.js?lifecycle');
    const events = new Map(), timers = new Map();
    let serial = 0, context;
    const node = () => ({
        connect() {}, disconnect() {}, start() {}, stop() {},
        gain:{ setTargetAtTime() {} }, frequency:{}, Q:{}, playbackRate:{},
    });
    class SilentContext {
        constructor() { context = this; }
        state = 'running';
        sampleRate = 8;
        currentTime = 0;
        createGain = node;
        createBufferSource = node;
        createBiquadFilter = node;
        createOscillator = node;
        createBuffer() { return { getChannelData:() => new Float32Array(16) }; }
        async suspend() { this.state = 'suspended'; }
        async resume() { this.state = 'running'; }
    }
    const stubs = {
        document:{ hidden:false, addEventListener:(e,fn) => events.set(e,fn) },
        AudioContext:SilentContext,
        setTimeout:fn => { timers.set(++serial,fn); return serial; },
        clearTimeout:key => timers.delete(key),
    };
    for (const [k,v] of Object.entries(stubs)) {
        const before = Object.getOwnPropertyDescriptor(globalThis,k);
        Object.defineProperty(globalThis,k,{ value:v, configurable:true });
        t.after(() => before ? Object.defineProperty(globalThis,k,before) : delete globalThis[k]);
    }
    sound.init();
    sound.configure({ vol:0 });
    sound.unlock();
    assert.equal(context, undefined);
    sound.configure({ vol:0.6 });
    sound.unlock();
    for (let i = 0; i < 50; i++) sound.setScene(i % 2 ? { ...hall, mood:'cozy' } : harbor);
    assert.ok(timers.size <= 2);
    document.hidden = true;
    events.get('visibilitychange')({ type:'visibilitychange' });
    assert.equal(context.state, 'suspended');
    assert.equal(timers.size, 0);
    sound.setScene(harbor);
    document.hidden = false;
    events.get('visibilitychange')({ type:'visibilitychange' });
    await Promise.resolve();
    assert.equal(context.state, 'running');
    assert.equal(timers.size, 0);
    sound.setScene({ ...hall, mood:'cozy' });
    assert.ok(timers.size > 0);
    sound.configure({ vol:0 });
    assert.equal(timers.size, 0);
});
