import { focusWords } from './director.js';
import { playWords } from './words.js';

// One local canvas behind a visible line, never a permanent layer per message.
// Points use a perspective projection. Each six-point crystal is a rotating
// bipyramid with depth-sorted faces, shaded by a fixed light above the word.
const palettes = {
    hypnosis:['#ba7afa','#efb6ff'], thought:['#9679ff','#ebcbff'],
    fear:['#ab79ef','#edbbff'], stammer:['#a576da','#ceb7ff'],
    cold:['#448aff','#a7f2ff'], whisper:['#789ffa','#caf4ff'],
    shout:['#ff6050','#ffdc91'], interrupt:['#ff715d','#ffc891'],
    signal:['#38bef0','#d3ffff'], incoming:['#629ffa','#a0ecff'],
    memory:['#ed884e','#ffdfa0'], warm:['#fb6997','#ffc9db'],
    chime:['#ffa248','#fff2ab'], reveal:['#db9553','#ffdc87'], exposed:['#ed7e3d','#ffe391'],
};
const tau = 2 * Math.PI;
const { sin, cos } = Math;
const clamp = (x, max = 1) => Math.min(max, Math.max(0, x));

function point(x, y, z) {
    const k = 240 / (240 - z);
    return [x * k, y * k, k];
}

function facet(c, x, y, r, angle, tint, light) {
    const vertices = [];
    function tilt(a, b, d) {
        const yy = b * .91 + d * .415;
        return [r * (a * cos(angle) - yy * sin(angle)), r * (a * sin(angle) + yy * cos(angle)), d * .91 - b * .415];
    }
    for (let i = 0; i < 4; i++) {
        const u = angle * 1.7 + i * tau / 4;
        vertices.push(tilt(cos(u) * .63, 0, sin(u) * .63));
    }
    const faces = [];
    for (const sign of [-1, 1]) {
        const apex = tilt(0, sign * 1.36, 0);
        for (let i = 0; i < 4; i++) {
            const a = vertices[i], b = vertices[(i+1) % 4];
            faces.push({ a, b, apex, depth:apex[2]+a[2]+b[2], shine:cos(angle * 1.7 + i * tau / 4) - sign * .55 });
        }
    }
    for (const { a,b,apex,shine } of faces.sort((f,g) => f.depth - g.depth)) {
        c.fillStyle = shine > 1 ? '#fffaff' : shine > .25 ? light : shine > -.35 ? tint : '#514673';
        c.beginPath();
        c.moveTo(x + a[0], y + a[1]);
        c.lineTo(x + b[0], y + b[1]);
        c.lineTo(x + apex[0], y + apex[1]);
        c.fill();
    }
}

function orbit(c, t, radius, fx, tint, light) {
    const pulse = fx === 'chime', soft = fx === 'whisper';
    const tilt = pulse ? .4 : soft ? .23 : .45 + sin(t * 5) * .13;
    for (let i = 0; i < (soft ? 2 : 3); i++) {
        const roll = (i - 1) * (pulse ? .035 : soft ? .075 : .22) + sin(t * 6) * .06;
        const r = radius * (pulse ? .45 + ((t * 1.6 + i / 3) % 1) * 1.17 : 1 + .21 * i);
        const angle = t * tau * (i === 1 ? -1 : 1) + i * 2;
        c.save();
        c.rotate(roll);
        function onRing(a) {
            return point(cos(a) * r, sin(a) * r * tilt, sin(a) * r * .8);
        }
        const [x,y,k] = onRing(angle);
        const gradient = c.createLinearGradient(-r,0,r,0);
        gradient.addColorStop(0, tint + 'ad');
        gradient.addColorStop(.5, light + '39');
        gradient.addColorStop(1, light + 'b0');
        c.strokeStyle = gradient;
        c.lineWidth = soft ? .7 : 1;
        if (pulse) c.globalAlpha *= 1 - ((t * 1.6 + i / 3) % 1);
        c.beginPath();
        for (let n = 0; n <= 56; n++) {
            const [px,py] = onRing(angle + tau * n / 56);
            c.lineTo(px, py);
        }
        c.stroke();
        if (!soft) facet(c,x,y,5*k,angle,tint,light);
        c.restore();
    }
}

function transmission(c, t, tint, light) {
    for (let i = -22; i <= 22; i++) {
        const d = (i / 22 - t * 3 + 1.5);
        const size = 1 + (3 + 22 * Math.exp(-d*d*6)) * (.54 + .46 * sin(i * 15 + t * 19));
        c.fillStyle = Math.abs(d) < .14 ? light : tint + '77';
        c.fillRect(4*i, -size, 1.7, size * 2);
    }
}

function draw(c, fx, t, radius, intensity) {
    const [tint, light] = palettes[fx];
    const shock = fx === 'shout' || fx === 'interrupt';
    const icy = fx === 'cold' || fx === 'fear' || fx === 'stammer';
    const ring = ['hypnosis','thought','whisper','chime'].includes(fx);
    const signal = fx === 'signal' || fx === 'incoming';
    const fade = clamp(t * 9) * (1 - clamp((t-.52)/.48));
    const out = 1 - (1-t) ** (shock ? 5 : 2);
    c.globalAlpha = fade * clamp(intensity);
    const glow = c.createRadialGradient(0,0,1,0,0,100);
    glow.addColorStop(0, tint + '55');
    glow.addColorStop(1, tint + '00');
    c.fillStyle = glow;
    c.fillRect(-100,-100,200,200);
    if (ring) orbit(c,t,radius * (.44 + .55 * out),fx,tint,light);
    if (signal) transmission(c,t,tint,light);
    for (let i = 0; i < (ring || signal ? 10 : 24) * intensity; i++) {
        const u = i * 2.4 + (ring ? t * 2.7 : .1);
        const a = sin(i * 27.1);
        const r = (radius + 14 + 35 * a) * (.3 + out * 1.35);
        const [x,y,k] = point(cos(u) * r, sin(u) * r * .45 - (ring || shock || icy ? 0 : t * 50), a * 53 + t * 36);
        c.globalAlpha = fade * (.56 + .4 * cos(i + t * 6)) * clamp(intensity);
        if (shock) {
            c.strokeStyle = i % 2 ? tint : light;
            c.lineWidth = k * 1.6;
            c.beginPath();
            c.moveTo(x * .6,y * .6);
            c.lineTo(x,y);
            c.stroke();
        } else if (icy && i % 2 === 0) {
            facet(c,x,y,(4 + 3*a)*k,u + t * 4,tint,light);
        } else {
            const d = k * (1.7 + a);
            c.fillStyle = i % 3 ? light : tint;
            c.beginPath();
            c.ellipse(x,y,d * .6,d * (ring ? 1 : 1.7),u+t*5,0,tau);
            c.fill();
        }
    }
}

let active;
export function stopDepth() {
    if (!active) return;
    cancelAnimationFrame(active.frame);
    active.canvas.remove();
    active.block.classList.remove('et-depth-on');
    document.removeEventListener('visibilitychange', stopDepth);
    active = null;
}

export function playDepth(block, fx) {
    const settings = globalThis.SillyTavern?.getContext()?.extensionSettings?.elephant_stage || {};
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    if (!Object.hasOwn(palettes,fx) || reduced.matches || document.hidden || !block.isConnected
        || settings.wordDepth === false || settings.storyArt === false || settings.effects === false) return;
    const rect = block.getBoundingClientRect();
    const focus = block.querySelector('.et-focus')?.getClientRects()[0];
    const x = focus ? focus.left - rect.left + focus.width / 2 : rect.width * .55;
    const y = focus ? focus.top - rect.top + focus.height / 2 : Math.min(42, rect.height * .6);
    const width = Math.min(380, Math.round(rect.width)), height = Math.min(148, Math.round(rect.height));
    if (width < 30 || height < 14 || rect.top+y < 0 || rect.top+y > innerHeight) return;
    const canvas = document.createElement('canvas');
    const c = canvas.getContext('2d');
    if (!c) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const left = clamp(x - width / 2, rect.width - width);
    const top = clamp(y - height / 2, rect.height - height);
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    canvas.className = 'et-depth';
    canvas.setAttribute('aria-hidden', 'true');
    Object.assign(canvas.style, { left:left + 'px', top:top + 'px', width:width + 'px', height:height + 'px' });
    stopDepth();
    block.classList.add('et-depth-on');
    block.append(canvas);
    document.addEventListener('visibilitychange',stopDepth);
    const radius = 37 + clamp((focus?.width || 50) * .4, 46);
    const intensity = Math.min(1.5, Math.max(.2, Number(settings.intensity) || 1));
    const duration = fx === 'shout' || fx === 'interrupt' ? 1000 : 2250;
    const start = performance.now();
    const job = { block, canvas };
    active = job;
    let then = -100;
    c.scale(dpr,dpr);
    function paint(now) {
        if (job !== active) return;
        const t = (now - start) / duration;
        if (!canvas.isConnected || t > 1 || reduced.matches || document.hidden) { stopDepth(); return; }
        if (now - then >= 30) {
            then = now;
            c.clearRect(0,0,width,height);
            c.save();
            c.translate(x-left,y-top);
            draw(c,fx,Math.max(0,t),radius,intensity);
            c.restore();
        }
        job.frame = requestAnimationFrame(paint);
    }
    job.frame = requestAnimationFrame(paint);
}

// A tap can repeat an accent that landed while the reader was elsewhere.
// Leave long presses, text selection and embedded object/clue buttons alone.
export function bindReplay(chat) {
    if (!chat) return;
    function replay(event) {
        if (event.defaultPrevented || (event.type === 'keydown' && !['Enter',' '].includes(event.key))
            || document.body.matches('.ec-sheet-open,.eg-sheet-open,.et-sheet-open,.et-drawer-open')
            || document.getSelection()?.isCollapsed === false || event.target.closest('button,a,input,textarea')) return;
        const word = event.target.closest('span.et-focus[data-voice]');
        const block = word?.closest('.et-word-accent');
        if (!block || word.querySelector('button') || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        if (event.type === 'keydown') event.preventDefault();
        if (word.classList.contains('et-word-live')) return;
        playWords(block);
        playDepth(block, word.dataset.voice);
    }
    chat.addEventListener('click', replay);
    chat.addEventListener('keydown', replay);
}

const examples = [
    ['hypnosis','Гипноз','Слушай только мой голос.','голос'],
    ['fear','Дрожь','Подожди… там кто-то есть.','Подожди'],
    ['whisper','Шёпот','Тише. Нас могут услышать.','Тише'],
    ['shout','Крик','СТОЙ! Там обрыв!','СТОЙ'],
    ['cold','Холод','Уходи. Сейчас же.','Уходи'],
    ['signal','Помехи','Приём… сигнал пропадает.','сигнал'],
    ['thought','Мысли','Так вот что это значило.','значило'],
    ['chime','Звон','Дзинь. Лифт остановился.','Дзинь'],
    ['stammer','Запинка','П-постой, я не договорила.','П-постой'],
    ['warm','Тепло','Знаешь, я скучала.','скучала'],
    ['memory','Память','Где-то я уже видел этот знак.','знак'],
    ['reveal','Озарение','Это же наш ключ!','ключ'],
];

// The preview uses the same accents, geometry and timing as a new reply.
// The settings sheet already handles touch, scrolling and the back button.
export function mountSamples(root, settings) {
    if (!root || root.querySelector('button')) return;
    const demo = document.createElement('div');
    demo.className = 'et-sample-scene';
    const note = document.createElement('small');
    const choices = document.createElement('div');
    choices.className = 'et-sample-options';
    root.append(demo,choices,note);
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    let selected = 0;
    function preview(index) {
        const [fx,,line,phrase] = examples[index];
        const config = settings();
        selected = index;
        const enabled = config.storyArt && config.effects && config.separateVoices;
        const block = document.createElement('div');
        block.className = 'et-sample et-live-beat';
        block.dataset.beat = fx;
        block.style.setProperty('--beam', palettes[fx][0]);
        block.textContent = '«' + line + '»';
        demo.replaceChildren(block);
        if (enabled) {
            focusWords(block,phrase,fx);
            playWords(block);
            playDepth(block,fx);
        }
        note.textContent = !enabled ? 'Включи эффекты сцены, разделение сообщений и анимации реплик.'
            : reduced.matches ? 'На устройстве включено уменьшение движения.'
            : 'Для повтора коснись названия или выделенного слова в чате.';
        for (const [i,el] of [...choices.children].entries()) el.setAttribute('aria-pressed',String(index === i));
    }
    for (const [i,[,name]] of examples.entries()) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = name;
        button.onclick = () => preview(i);
        choices.append(button);
    }
    root.ontoggle = () => {
        if (root.open) preview(selected);
        else if (active && root.contains(active.canvas)) stopDepth();
    };
    root.closest('.et-group')?.addEventListener('change', () => {
        if (root.open) requestAnimationFrame(() => preview(selected));
    });
}
