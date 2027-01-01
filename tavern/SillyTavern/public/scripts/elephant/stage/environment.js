import { hashText } from '../memory/translate.js';
import { heuristicScene, parseSceneJson } from './scene.js';
import { daylight } from '../game/transition.js';

const sky = {
    dawn: ['#ffbb9c', '#b09fff'],
    day: ['#ffe2b5', '#85baff'],
    dusk: ['#ff9061', '#bb8afb'],
    night: ['#a8bfff', '#7766e6'],
};
const weatherLight = {
    rain: ['#a1c9ff', '#7b8ac4'], storm: ['#a9b5ed', '#625297'],
    snow: ['#e7f2ff', '#acbffa'], blizzard: ['#d3e6ff', '#90a7cf'],
    fog: ['#e1d8dd', '#a8a4c5'], ash: ['#ffb288', '#b4768e'], sandstorm: ['#ffd087', '#cb8152'],
};

function mix(from, to, k) {
    return '#' + [1, 3, 5].map(i => {
        const a = parseInt(from.slice(i, i + 2), 16);
        const b = parseInt(to.slice(i, i + 2), 16);
        return Math.round(a + (b - a) * k).toString(16).padStart(2, '0');
    }).join('');
}

// The same location has the same light source on return. No assumptions
// about landmarks, technology or the genre of the card.
export function lighting(scene) {
    const time = Object.hasOwn(sky, scene.time) ? scene.time : 'day';
    const place = String(scene.location || '').toLowerCase().replace(/[\s\p{P}]+/gu, '');
    let seed = 5381;
    for (const ch of place) seed = (Math.imul(seed, 33) ^ ch.codePointAt(0)) >>> 0;
    const weather = Object.hasOwn(weatherLight, scene.weather) ? weatherLight[scene.weather] : null;
    const clock = typeof scene.clock === 'string' && daylight(scene.clock) === time ? scene.clock : '';
    const hour = clock ? Number(clock.slice(11, 13)) : null;
    // Smooth the approach to sunset without repainting every game minute.
    const warmth = time === 'day' ? Math.max(0, ((hour ?? 12) - 13) / 5) : 0;
    const [key, fill] = sky[time];
    const sunlight = mix(key, weather?.[0] ?? sky.dusk[0], weather ? 0.62 : warmth * 0.72);
    const airlight = mix(fill, weather?.[1] ?? sky.dusk[1], weather ? 0.62 : warmth);
    return {
        sunlight: scene.indoor ? mix(sunlight, '#ffb679', time === 'night' ? 0.51 : 0.33) : sunlight,
        airlight,
        indoors: !!scene.indoor,
        soft: !!weather,
        wet: scene.weather === 'rain' || scene.weather === 'storm',
        // Light enters from either edge. A slow shift in angle makes long waits perceptible.
        mirror: (seed >>> 2) % 2 === 0,
        angle: 12 + seed % 15 + Math.round(Math.abs((hour ?? 12) - 12) * 1.2),
        height: 17 + (seed >>> 5) % 15 + Math.round(warmth * 9),
        level: (time === 'night' ? 0.70 : 1) * (weather ? 0.86 : 1),
    };
}

// A new background is painted only when its appearance changes. Keep
// yesterday's palette on the outgoing surface so even the base tone dissolves.
// There are at most two layers, no per-frame style writes or layout reads.
export function paintEnvironment(root, scene, enabled, motion) {
    if (!root) return;
    const body = document.body.style;
    const base = root.querySelector('.et-bd-gradient');
    base.hidden = enabled;
    if (!enabled) {
        root.querySelectorAll('.et-atmosphere').forEach(el => el.remove());
        body.removeProperty('--et-sunlight');
        body.removeProperty('--et-airlight');
        body.removeProperty('--et-source-x');
        return;
    }
    const light = lighting(scene);
    const palette = ['--et-accent','--et-accent-2','--et-bg-a','--et-bg-b','--et-glow']
        .map(prop => [prop, document.documentElement.style.getPropertyValue(prop)]);
    const key = JSON.stringify([light, palette]);
    const previous = root.querySelector('.et-atmosphere:not(.et-outgoing)');
    if (previous?.dataset.key === key && motion) return;
    root.querySelector('.et-atmosphere.et-outgoing')?.remove();
    previous?.getAnimations?.().forEach(a => a.cancel());
    if (previous?.dataset.key === key) return;

    const layer = document.createElement('div');
    layer.className = 'et-atmosphere';
    layer.dataset.key = key;
    for (const [prop, value] of palette) layer.style.setProperty(prop, value);
    const ground = document.createElement('div');
    ground.className = 'et-bd-gradient';
    const rays = document.createElement('div');
    rays.className = 'et-rays';
    rays.classList.toggle('et-enclosed', light.indoors);
    rays.classList.toggle('et-diffuse', light.soft);
    if (light.mirror) rays.style.transform = 'scaleX(-1)';
    if (light.wet) {
        const glass = document.createElement('div');
        glass.className = 'et-wet-glass';
        rays.append(glass);
    }
    for (const style of [body, layer.style]) {
        style.setProperty('--et-sunlight', light.sunlight);
        style.setProperty('--et-airlight', light.airlight);
    }
    body.setProperty('--et-source-x', light.mirror ? '88%' : '12%');
    // Hex alpha also works in WebViews predating color-mix().
    layer.style.setProperty('--et-key', light.sunlight + '70');
    layer.style.setProperty('--et-fill', light.airlight + '61');
    layer.style.setProperty('--et-ray-light', light.sunlight + '26');
    layer.style.setProperty('--et-incidence', light.angle + 'deg');
    layer.style.setProperty('--et-source-y', light.height + '%');
    layer.style.setProperty('--et-luminance', String(light.level));
    layer.append(ground, rays);
    root.querySelector('.et-bd-a').before(layer);

    if (previous && motion && layer.animate) {
        previous.classList.add('et-outgoing');
        const options = { duration: 1250, easing: 'ease-in-out' };
        const fade = previous.animate({ opacity: [1, 0] }, options);
        fade.onfinish = fade.oncancel = () => previous.remove();
        layer.animate({ opacity: [0, 1], transform: ['scale(1.025)', 'scale(1)'] }, options);
    } else {
        previous?.remove();
    }
}

export function messageKey(chat, id) {
    const msg = chat[id];
    return msg && [id, msg.swipe_id ?? 0, hashText(String(msg.mes || ''))];
}

export function matchesMessage(chat, key) {
    if (!Array.isArray(key)) return false;
    const actual = messageKey(chat, key[0]);
    return Boolean(actual && actual[1] === key[1] && actual[2] === key[2]);
}

export function rememberScene(data, chat, id, scene) {
    // Don't persist one-shot particles, power overrides or the model's HTML.
    const { mood, intensity, weather, time, indoor, location, clock, source: reader } = scene;
    const snapshot = { mood, intensity, weather, time, indoor, location, clock, source: reader };
    const source = messageKey(chat, id);
    if (!source) return;
    const frames = Array.isArray(data.frames) ? data.frames : [];
    data.scene = snapshot;
    data.frames = [...frames.filter(f => f?.source?.[0] !== id || f.source[1] !== source[1]), { source, scene: snapshot }].slice(-12);
}

// An earlier swipe can be selected again. Never let a discarded reply
// provide the light, weather or illustration for the active version.
export function recalledScene(data, chat, id, game) {
    const frames = Array.isArray(data?.frames) ? data.frames : [];
    let previous;
    for (const frame of frames) {
        if (frame?.scene && frame.source?.[0] <= id && frame.source[0] >= (previous?.source[0] ?? 0)
            && matchesMessage(chat, frame.source)) previous = frame;
    }
    const legacy = !frames.length && data?.scene;
    const saved = previous?.scene || legacy;
    const current = previous?.source[0] === id || Boolean(legacy);
    let result = current ? saved : heuristicScene(chat[id]?.mes, saved || null);
    if (game?.active) {
        // Use the accepted game snapshot, never a new RPC or a fresh time roll.
        let state = game.initial;
        for (let i = chat.length - 1; i >= 0; i--) {
            const record = chat[i]?.extra?.elephant_game;
            if (!record?.state || (record.replyStamp && record.replyStamp !== hashText(chat[i].mes))) continue;
            state = record.state;
            break;
        }
        if (state) {
            const sameClock = current && result.clock === state.time;
            const update = { clock: state.time, time: sameClock ? result.time : undefined,
                weather: state.weather, location: state.location || result.location };
            result = parseSceneJson(JSON.stringify(update), result) ?? result;
        }
    }
    return { ...result, events: [] };
}

export function currentImage(data, chat) {
    return data?.imageSource && !matchesMessage(chat, data.imageSource) ? '' : data?.sceneImage || '';
}

// Both slots may still be loading when the active chat or swipe changes.
// Detach obsolete callbacks and do not leave the old image under the new chat.
export function showBackdrop(bd, url, dimmer, reset = false) {
    if (!bd) return;
    bd.style.setProperty('--et-bd-dim', String(dimmer));
    const a = bd.querySelector('.et-bd-a');
    const b = bd.querySelector('.et-bd-b');
    for (const img of [a, b]) {
        img.onload = null;
        if (reset || !url) {
            img.classList.remove('et-show');
            img.removeAttribute('src');
        }
    }
    if (reset || !url) bd.classList.remove('et-has-img');
    if (!url) return;
    const front = a.classList.contains('et-show') ? a : b;
    if (front.classList.contains('et-show') && front.getAttribute('src') === url) return;
    const back = front === a ? b : a;
    back.onload = () => {
        if (back.getAttribute('src') !== url) return;
        back.onload = null;
        back.classList.add('et-show');
        front.classList.remove('et-show');
        bd.classList.add('et-has-img');
    };
    back.src = url;
}
