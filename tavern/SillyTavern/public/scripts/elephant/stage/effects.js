/*
 * Elephant Stage — ambient effects layer.
 * One full-screen canvas under the chat, a small particle system and a few
 * one-shot "events" (hit, flash, hearts, lightning). Cheap by design: capped
 * particle counts, DPR capped at 1.5, paused when the page is hidden.
 */

const TAU = Math.PI * 2;
const MAX_AMBIENT = 180;
const MAX_BURSTS = 90;
const rand = (a, b) => a + Math.random() * (b - a);

/** Ambient presets: how many particles and how they look/move. */
const AMBIENT = {
    none: null,
    dust: { count: 26, spawn: p => base(p, { r: rand(0.6, 1.8), vx: rand(-4, 4), vy: rand(-3, 3), a: rand(0.15, 0.4), color: '255,240,220', glow: 0 }) },
    rain: { count: 90, spawn: p => base(p, { len: rand(10, 22), vx: -60, vy: rand(520, 760), a: rand(0.25, 0.5), color: '190,210,255', kind: 'line' }) },
    storm: { count: 140, spawn: p => base(p, { len: rand(16, 30), vx: -160, vy: rand(800, 1100), a: rand(0.3, 0.6), color: '200,215,255', kind: 'line' }) },
    snow: { count: 70, spawn: p => base(p, { r: rand(1.2, 3.2), vx: rand(-14, 14), vy: rand(22, 55), a: rand(0.5, 0.9), color: '255,255,255', sway: rand(0.5, 1.6) }) },
    embers: { count: 40, spawn: p => base(p, { r: rand(1, 2.6), vx: rand(-12, 12), vy: rand(-70, -30), a: rand(0.5, 0.95), color: '255,150,60', glow: 8, fromBottom: true, life: rand(3, 7) }) },
    fireflies: { count: 22, spawn: p => base(p, { r: rand(1.4, 2.4), vx: rand(-10, 10), vy: rand(-10, 10), a: 0.9, color: '255,206,140', glow: 12, pulse: rand(0.6, 1.6), wander: true, anywhere: true }) },
    stars: { count: 60, spawn: p => base(p, { r: rand(0.5, 1.4), vx: 0, vy: 0, a: rand(0.3, 0.9), color: '255,255,255', pulse: rand(0.3, 1.2), topOnly: true }) },
    petals: { count: 26, spawn: p => base(p, { r: rand(3, 6), vx: rand(10, 40), vy: rand(30, 60), a: rand(0.6, 0.9), color: '255,170,200', kind: 'petal', spin: rand(-2, 2), sway: rand(0.6, 1.4) }) },
    fog: { count: 7, spawn: p => base(p, { r: rand(160, 320), vx: rand(-8, 8), vy: rand(-2, 2), a: rand(0.05, 0.11), color: '200,205,220', kind: 'fog' }) },
    sparkles: { count: 30, spawn: p => base(p, { r: rand(0.8, 2), vx: rand(-6, 6), vy: rand(-18, -4), a: 0.9, color: '200,170,255', glow: 10, pulse: rand(1, 3), life: rand(2, 5), anywhere: true }) },
    leaves: { count: 24, spawn: p => base(p, { r: rand(4, 7), vx: rand(30, 90), vy: rand(30, 70), a: rand(0.6, 0.9), color: ['214,140,60', '190,160,70', '170,90,50', '212,119,99'][Math.floor(rand(0, 4))], kind: 'petal', spin: rand(-3, 3), sway: rand(0.8, 1.8) }) },
    blizzard: { count: 150, spawn: p => base(p, { r: rand(1, 2.6), vx: rand(-260, -140), vy: rand(120, 240), a: rand(0.5, 0.95), color: '240,248,255', sway: rand(1, 2.4) }) },
    sandstorm: { count: 120, spawn: p => base(p, { len: rand(4, 12), vx: rand(380, 620), vy: rand(-10, 40), a: rand(0.2, 0.5), color: '222,190,130', kind: 'streak' }) },
    wind: { count: 26, spawn: p => base(p, { len: rand(40, 110), vx: rand(500, 800), vy: rand(-6, 6), a: rand(0.06, 0.16), color: '230,240,255', kind: 'streak' }) },
    bubbles: { count: 30, spawn: p => base(p, { r: rand(2, 7), vx: rand(-6, 6), vy: rand(-70, -25), a: rand(0.25, 0.55), color: '170,225,255', kind: 'ring', sway: rand(0.8, 2), fromBottom: true }) },
    smoke: { count: 9, spawn: p => base(p, { r: rand(120, 260), vx: rand(-10, 10), vy: rand(-14, -4), a: rand(0.07, 0.14), color: '70,70,78', kind: 'fog' }) },
    hearts: { count: 16, spawn: p => base(p, { r: rand(5, 10), vx: rand(-8, 8), vy: rand(-45, -20), a: rand(0.45, 0.8), color: '255,120,170', kind: 'heart', sway: rand(0.6, 1.4), fromBottom: true }) },
    confetti: { count: 46, spawn: p => base(p, { r: rand(3, 5.5), vx: rand(-20, 20), vy: rand(60, 130), a: rand(0.7, 1), color: ['255,209,102', '255,111,181', '120,200,255', '255,175,125', '200,150,255'][Math.floor(rand(0, 5))], kind: 'petal', spin: rand(-6, 6), sway: rand(1, 2.4) }) },
    digital: { count: 60, spawn: p => base(p, { len: rand(8, 26), vx: 0, vy: rand(160, 420), a: rand(0.2, 0.6), color: '120,163,255', kind: 'line' }) },
    bloodrain: { count: 80, spawn: p => base(p, { len: rand(10, 22), vx: -40, vy: rand(460, 700), a: rand(0.3, 0.6), color: '190,30,40', kind: 'line' }) },
    lanterns: { count: 14, spawn: p => base(p, { r: rand(3, 6), vx: rand(-6, 6), vy: rand(-22, -8), a: rand(0.6, 0.95), color: '255,190,110', glow: 18, pulse: rand(0.3, 0.8), sway: rand(0.3, 0.8), fromBottom: true }) },
    motes: { count: 34, spawn: p => base(p, { r: rand(0.8, 2.2), vx: rand(-5, 5), vy: rand(-14, -4), a: rand(0.5, 0.9), color: '255,236,170', glow: 10, pulse: rand(0.5, 1.4), life: rand(4, 8), anywhere: true }) },
    ash: { count: 34, spawn: p => base(p, { r: rand(1, 2.4), vx: rand(-20, 20), vy: rand(10, 30), a: rand(0.2, 0.5), color: '160,150,150', sway: rand(0.4, 1) }) },
};

function base(p, o) {
    return Object.assign(p, { x: 0, y: 0, r: 2, len: 0, vx: 0, vy: 0, a: 1, color: '255,255,255', glow: 0, kind: 'dot', spin: 0, rot: rand(0, TAU), sway: 0, pulse: 0, t: rand(0, 10), life: 0, age: 0, fromBottom: false, topOnly: false, wander: false, anywhere: false }, o);
}

export class Effects {
    constructor() {
        this.canvas = document.createElement('canvas');
        this.canvas.id = 'et-fx';
        this.ctx = this.canvas.getContext('2d');
        this.particles = [];
        this.bursts = [];
        this.motion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
        this.textures = new Map();
        this.ticket = null;
        this.layers = [];
        this.intensity = 1;
        this.enabled = true;
        this.running = false;
        this.last = 0;
        this.resize = this.resize.bind(this);
        this.frame = this.frame.bind(this);
        window.addEventListener('resize', this.resize);
        const pause = event => {
            if (event?.type === 'freeze' || document.hidden || this.motion?.matches) {
                this.stop();
                this.bursts.length = 0;
                this.ctx?.clearRect(0, 0, this.w, this.h);
            } else {
                this.start();
            }
        };
        for (const type of ['visibilitychange', 'freeze', 'resume']) document.addEventListener(type, pause);
        this.onMotionChange(pause);
    }

    onMotionChange(handler) {
        if (this.motion?.addEventListener) this.motion.addEventListener('change', handler);
        else this.motion?.addListener?.(handler); // Older Android WebViews
    }

    mount(parent) {
        parent.appendChild(this.canvas);
        this.resize();
    }

    resize() {
        if (!this.ctx) return;
        const w = Math.max(1, window.innerWidth);
        const h = Math.max(1, window.innerHeight);
        const dpr = Math.min(window.devicePixelRatio || 1, 1.5, Math.sqrt(1400000 / (w * h)));
        // Android insets events often repeat without changing the viewport.
        if (w === this.w && h === this.h && this.dpr === dpr) return;
        if (this.w && this.h) {
            for (const p of this.particles) {
                p.x *= w / this.w;
                p.y *= h / this.h;
            }
        }
        this.dpr = dpr;
        this.w = w;
        this.h = h;
        this.canvas.width = Math.round(this.w * dpr);
        this.canvas.height = Math.round(this.h * dpr);
        this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    /** layers: list of ambient preset names, e.g. ['rain', 'fog']. */
    setAmbient(layers, intensity = 1) {
        if (!this.enabled || !this.ctx) return;
        const list = [...new Set(Array.isArray(layers) ? layers : [layers])]
            .filter(n => typeof n === 'string' && Object.hasOwn(AMBIENT, n) && AMBIENT[n]).slice(0, 2);
        const level = Number.isFinite(intensity) ? Math.max(0, Math.min(1.5, intensity)) : 1;
        if (list.join('+') === this.layers.join('+') && this.intensity === level) return;
        this.intensity = level;
        this.layers = list;
        // Reuse falling rain etc. across mood changes. Limit a frantic series of
        // swipes to one outgoing layer, even before the first animation frame.
        const next = [];
        const old = this.particles;
        const total = list.reduce((sum, name) => sum + AMBIENT[name].count, 0);
        const density = Math.min(level, MAX_AMBIENT / Math.max(1, total));
        for (const name of list) {
            const count = Math.min(MAX_AMBIENT - next.length, Math.round(AMBIENT[name].count * density));
            const existing = old.filter(p => p.preset === name && !p.dying);
            for (let i = 0; i < count; i++) next.push(existing[i] ?? this.spawn(name, true));
        }
        if (level && !document.hidden && !this.motion?.matches) {
            for (const p of old) {
                if (next.length >= MAX_AMBIENT) break;
                if (p.dying || !p.fade || list.includes(p.preset)) continue;
                p.dying = true;
                next.push(p);
            }
        }
        this.particles = next;
        if (!next.length && !this.bursts.length) {
            this.stop();
            this.ctx.clearRect(0, 0, this.w, this.h);
        } else this.start();
    }

    spawn(name, scatter, target = {}) {
        const p = AMBIENT[name].spawn(target);
        // A foreground drop is wider, brighter and crosses the view faster.
        p.depth = rand(0.52, 1.16);
        p.r *= p.depth;
        p.len *= p.depth;
        p.vx *= p.depth;
        p.vy *= p.depth;
        p.a *= Math.min(1, p.depth);
        p.preset = name;
        p.fade = scatter ? 0 : 1;
        p.x = rand(0, this.w);
        if (p.kind === 'fog') {
            p.y = rand(this.h * 0.2, this.h);
        } else if (p.anywhere) {
            p.y = rand(this.h * 0.1, this.h * 0.95);
            if (!scatter) p.fade = 0;
        } else if (p.topOnly) {
            p.y = rand(0, this.h * 0.45);
        } else if (!scatter && (p.kind === 'streak' || (p.vx && Math.random() < Math.abs(p.vx) * this.h / (Math.abs(p.vx) * this.h + Math.abs(p.vy) * this.w)))) {
            // Enter laterally in proportion to the wind and viewport shape.
            p.x = p.vx < 0 ? this.w + 10 : -10;
            p.y = rand(0, this.h);
        } else if (p.fromBottom || p.vy < 0) {
            p.y = scatter ? rand(0, this.h) : this.h + 10;
        } else {
            p.y = scatter ? rand(0, this.h) : -20;
        }
        if (p.life) p.age = scatter ? rand(0, p.life) : 0;
        return p;
    }

    /** One-shot visual events. */
    burst(kind, opts = {}) {
        if (!this.enabled || !this.ctx || document.hidden || this.motion?.matches) return;
        const cx = opts.x ?? this.w / 2;
        const cy = opts.y ?? this.h * 0.55;
        const make = (n, f) => {
            const excess = this.bursts.length + n - MAX_BURSTS;
            if (excess > 0) this.bursts.splice(0, excess);
            for (let i = 0; i < n; i++) this.bursts.push(f(i));
        };
        switch (kind) {
            case 'hearts':
                make(14, () => ({ kind: 'heart', x: cx + rand(-80, 80), y: cy + rand(0, 60), vx: rand(-20, 20), vy: rand(-110, -60), r: rand(6, 12), a: 1, life: rand(1.6, 2.6), age: 0, color: '255,110,160' }));
                break;
            case 'sparks':
                make(26, () => { const ang = rand(0, TAU), sp = rand(160, 420); return { kind: 'spark', x: cx, y: cy, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, r: rand(1, 2.4), a: 1, life: rand(0.35, 0.8), age: 0, color: '255,200,120' }; });
                break;
            case 'magic':
                make(30, () => { const ang = rand(0, TAU), sp = rand(30, 140); return { kind: 'glow', x: cx + rand(-40, 40), y: cy + rand(-40, 40), vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp - 30, r: rand(1, 3), a: 1, life: rand(0.8, 1.8), age: 0, color: '190,160,255' }; });
                break;
            case 'blood':
                make(18, () => { const ang = rand(Math.PI * 1.1, Math.PI * 1.9), sp = rand(120, 300); return { kind: 'drop', x: cx, y: cy, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, r: rand(1.5, 3.5), a: 0.9, life: rand(0.6, 1.1), age: 0, g: 700, color: '170,20,30' }; });
                break;
            case 'fire':
                make(34, () => ({ kind: 'glow', x: cx + rand(-70, 70), y: cy + rand(20, 90), vx: rand(-30, 30), vy: rand(-260, -110), r: rand(2, 5), a: 1, life: rand(0.6, 1.3), age: 0, color: ['255,150,50', '255,200,90', '255,90,40'][Math.floor(rand(0, 3))] }));
                break;
            case 'ice':
                make(28, () => { const ang = rand(0, TAU), sp = rand(140, 380); return { kind: 'spark', x: cx, y: cy, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, r: rand(1.2, 2.8), a: 1, life: rand(0.5, 1), age: 0, color: '190,235,255' }; });
                break;
            case 'water':
                make(30, () => { const ang = rand(Math.PI * 1.15, Math.PI * 1.85), sp = rand(160, 380); return { kind: 'drop', x: cx + rand(-30, 30), y: cy + 40, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, r: rand(1.5, 3.5), a: 0.85, life: rand(0.7, 1.2), age: 0, g: 760, color: '130,200,255' }; });
                break;
            case 'smoke':
                make(12, () => ({ kind: 'puff', x: cx + rand(-60, 60), y: cy + rand(-20, 60), vx: rand(-40, 40), vy: rand(-70, -20), r: rand(40, 90), a: 0.28, life: rand(1.4, 2.4), age: 0, color: '150,150,160' }));
                break;
            case 'heal':
                make(26, () => ({ kind: 'glow', x: cx + rand(-90, 90), y: cy + rand(0, 110), vx: rand(-8, 8), vy: rand(-120, -50), r: rand(1.5, 3.5), a: 1, life: rand(1, 2), age: 0, color: '255,216,170' }));
                break;
            case 'poison':
                make(20, () => ({ kind: 'ring', x: cx + rand(-80, 80), y: cy + rand(20, 100), vx: rand(-10, 10), vy: rand(-90, -40), r: rand(3, 8), a: 0.9, life: rand(1, 1.9), age: 0, color: '196,128,255' }));
                break;
            case 'confetti':
                make(60, () => { const ang = rand(Math.PI * 1.1, Math.PI * 1.9), sp = rand(220, 520); return { kind: 'drop', x: cx, y: cy + 80, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, r: rand(2, 4), a: 1, life: rand(1.4, 2.4), age: 0, g: 520, color: ['255,209,102', '255,111,181', '120,200,255', '255,175,125', '200,150,255'][Math.floor(rand(0, 5))] }; });
                break;
            case 'coins':
                make(18, () => { const ang = rand(Math.PI * 1.2, Math.PI * 1.8), sp = rand(200, 420); return { kind: 'glow', x: cx, y: cy + 40, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, r: rand(3, 5), a: 1, life: rand(0.9, 1.5), age: 0, g: 900, color: '255,210,90' }; });
                break;
            case 'shatter':
                make(36, () => { const ang = rand(0, TAU), sp = rand(120, 460); return { kind: 'spark', x: cx, y: cy - 40, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, r: rand(1, 3), a: 1, life: rand(0.6, 1.2), age: 0, g: 900, color: '235,245,255' }; });
                break;
            case 'dark':
                make(26, () => { const ang = rand(0, TAU), d = rand(120, 260); return { kind: 'glow', x: cx + Math.cos(ang) * d, y: cy + Math.sin(ang) * d, vx: -Math.cos(ang) * d * 0.9, vy: -Math.sin(ang) * d * 0.9, r: rand(2, 5), a: 1, life: rand(0.8, 1.2), age: 0, color: '120,60,190' }; });
                break;
            case 'holy':
                make(30, () => ({ kind: 'glow', x: cx + rand(-110, 110), y: cy - 200 + rand(-40, 40), vx: rand(-6, 6), vy: rand(60, 160), r: rand(1.5, 3.5), a: 1, life: rand(1, 1.8), age: 0, color: '255,240,180' }));
                break;
            case 'stars':
                make(22, () => { const ang = rand(0, TAU), sp = rand(60, 220); return { kind: 'glow', x: cx, y: cy, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, r: rand(1.5, 3), a: 1, life: rand(0.9, 1.6), age: 0, color: '255,225,120' }; });
                break;
            default:
                return;
        }
        this.start();
    }

    start() {
        if (this.running || !this.enabled || !this.ctx || document.hidden || this.motion?.matches) return;
        if (!this.particles.length && !this.bursts.length) return;
        this.running = true;
        this.last = performance.now();
        this.ticket = requestAnimationFrame(this.frame);
    }

    stop() {
        this.running = false;
        if (this.ticket !== null) cancelAnimationFrame(this.ticket);
        this.ticket = null;
    }

    clear() {
        this.stop();
        this.particles = [];
        this.bursts = [];
        this.layers = [];
        this.ctx?.clearRect(0, 0, this.w, this.h);
    }

    setEnabled(on) {
        if (this.enabled === Boolean(on)) return;
        this.enabled = Boolean(on);
        if (!this.enabled) this.clear();
    }

    frame(now) {
        if (!this.running) return;
        this.ticket = null;
        const interval = this.bursts.length ? 1000 / 60 : 1000 / 30;
        if (now - this.last < interval - 1) {
            this.ticket = requestAnimationFrame(this.frame);
            return;
        }
        const dt = Math.min(0.065, (now - this.last) / 1000);
        this.last = now;
        const c = this.ctx;
        c.clearRect(0, 0, this.w, this.h);

        let keep = 0;
        for (const p of this.particles) {
            p.t += dt;
            if (p.dying) p.fade -= dt * 0.8;
            else if (p.fade < 1) p.fade = Math.min(1, p.fade + dt * 0.7);
            if (p.fade <= 0) continue;

            if (p.wander) {
                p.vx += rand(-30, 30) * dt;
                p.vy += rand(-30, 30) * dt;
                p.vx = Math.max(-18, Math.min(18, p.vx));
                p.vy = Math.max(-18, Math.min(18, p.vy));
            }
            const sway = p.sway ? Math.sin(p.t * p.sway) * 18 : 0;
            p.x += (p.vx + sway) * dt;
            p.y += p.vy * dt;
            p.rot += p.spin * dt;

            if (p.life) {
                p.age += dt;
                if (p.age > p.life) {
                    if (p.dying) continue;
                    this.spawn(p.preset, false, p);
                }
            }
            const margin = p.kind === 'fog' ? p.r : Math.max(40, p.len);
            if (p.y > this.h + margin || p.y < -margin || p.x < -margin || p.x > this.w + margin) {
                if (p.dying) continue;
                this.spawn(p.preset, p.kind === 'fog', p);
            }
            this.draw(c, p, p.fade);
            this.particles[keep++] = p;
        }
        this.particles.length = keep;

        const drag = Math.pow(0.985, dt * 60);
        let keepB = 0;
        for (const b of this.bursts) {
            b.age += dt;
            if (b.age >= b.life) continue;
            if (b.g) b.vy += b.g * dt;
            b.x += b.vx * dt;
            b.y += b.vy * dt;
            b.vx *= drag;
            const k = 1 - b.age / b.life;
            this.drawBurst(c, b, k);
            this.bursts[keepB++] = b;
        }
        this.bursts.length = keepB;

        if (!this.particles.length && !this.bursts.length) {
            this.running = false;
            c.clearRect(0, 0, this.w, this.h);
            return;
        }
        this.ticket = requestAnimationFrame(this.frame);
    }

    // Tiny, colour-keyed textures avoid recomputing large radial gradients
    // and applying a GPU shadow filter per mote on every frame.
    halo(c, color, x, y, radius, alpha) {
        let tile = this.textures.get(color);
        if (!tile) {
            tile = document.createElement('canvas');
            tile.width = tile.height = 96;
            const brush = tile.getContext('2d');
            if (!brush) return;
            const glow = brush.createRadialGradient(48, 48, 0, 48, 48, 48);
            glow.addColorStop(0, 'rgb(' + color + ')');
            glow.addColorStop(1, 'rgba(' + color + ',0)');
            brush.fillStyle = glow;
            brush.fillRect(0, 0, 96, 96);
            this.textures.set(color, tile);
        }
        c.globalAlpha = alpha;
        c.drawImage(tile, x - radius, y - radius, 2 * radius, 2 * radius);
        c.globalAlpha = 1;
    }

    draw(c, p, fade) {
        let alpha = p.a * fade;
        if (p.pulse) alpha *= 0.55 + 0.45 * Math.sin(p.t * p.pulse * 2);
        if (p.life) alpha *= Math.min(1, (p.life - p.age) / 1.2, p.age / 0.6 + 0.1);
        if (alpha <= 0.01) return;
        const col = `rgba(${p.color},${alpha.toFixed(3)})`;
        switch (p.kind) {
            case 'line':
                c.strokeStyle = col;
                c.lineWidth = p.depth;
                c.beginPath();
                c.moveTo(p.x, p.y);
                c.lineTo(p.x - p.vx / p.vy * p.len, p.y - p.len);
                c.stroke();
                break;
            case 'fog':
                this.halo(c, p.color, p.x, p.y, p.r, alpha);
                break;
            case 'streak':
                c.strokeStyle = col;
                c.lineWidth = 1;
                c.beginPath();
                c.moveTo(p.x, p.y);
                c.lineTo(p.x - p.len, p.y - p.vy / p.vx * p.len);
                c.stroke();
                break;
            case 'ring':
                c.strokeStyle = col;
                c.lineWidth = 1;
                c.beginPath();
                c.arc(p.x, p.y, p.r, 0, TAU);
                c.stroke();
                break;
            case 'heart': {
                const s = p.r;
                c.save();
                c.translate(p.x, p.y);
                c.fillStyle = col;
                c.beginPath();
                c.moveTo(0, s * 0.3);
                c.bezierCurveTo(-s, -s * 0.5, -s * 0.4, -s * 1.2, 0, -s * 0.5);
                c.bezierCurveTo(s * 0.4, -s * 1.2, s, -s * 0.5, 0, s * 0.3);
                c.fill();
                c.restore();
                break;
            }
            case 'petal':
                c.save();
                c.translate(p.x, p.y);
                c.rotate(p.rot);
                c.fillStyle = col;
                c.beginPath();
                c.ellipse(0, 0, p.r, p.r * (0.18 + 0.5 * Math.abs(Math.cos(p.t + p.rot))), 0, 0, TAU);
                c.fill();
                c.restore();
                break;
            default:
                if (p.glow) this.halo(c, p.color, p.x, p.y, p.glow, alpha * 0.36);
                if (p.depth > 1.04 && (p.preset === 'snow' || p.preset === 'blizzard')) {
                    this.halo(c, p.color, p.x, p.y, p.r * 3.8, alpha * 0.72);
                    break;
                }
                c.fillStyle = col;
                c.beginPath();
                c.arc(p.x, p.y, p.r, 0, TAU);
                c.fill();
        }
    }

    drawBurst(c, b, k) {
        const col = `rgba(${b.color},${(b.a * k).toFixed(3)})`;
        if (b.kind === 'heart') {
            const s = b.r * (0.8 + 0.4 * (1 - k));
            c.save();
            c.translate(b.x, b.y);
            c.fillStyle = col;
            c.beginPath();
            c.moveTo(0, s * 0.3);
            c.bezierCurveTo(-s, -s * 0.5, -s * 0.4, -s * 1.2, 0, -s * 0.5);
            c.bezierCurveTo(s * 0.4, -s * 1.2, s, -s * 0.5, 0, s * 0.3);
            c.fill();
            c.restore();
            return;
        }
        if (b.kind === 'spark') {
            c.strokeStyle = col;
            c.lineWidth = b.r;
            c.beginPath();
            c.moveTo(b.x, b.y);
            c.lineTo(b.x - b.vx * 0.03, b.y - b.vy * 0.03);
            c.stroke();
            return;
        }
        if (b.kind === 'ring') {
            c.strokeStyle = col;
            c.lineWidth = 1.2;
            c.beginPath();
            c.arc(b.x, b.y, b.r, 0, TAU);
            c.stroke();
            return;
        }
        if (b.kind === 'puff') {
            this.halo(c, b.color, b.x, b.y, b.r * (1.6 - k * 0.6), b.a * k);
            return;
        }
        if (b.kind === 'glow') this.halo(c, b.color, b.x, b.y, 12, b.a * k * 0.42);
        c.fillStyle = col;
        c.beginPath();
        c.arc(b.x, b.y, b.r, 0, TAU);
        c.fill();
    }
}

export const AMBIENT_PRESETS = Object.keys(AMBIENT);
