// Foreground accents. One short-lived layer per surface, no animation loop.
const symbols = {
    eye: 'M12 50Q50 2 88 50Q50 98 12 50Z M66 50a16 16 0 1 1-32 0 16 16 0 1 1 32 0 M56 50a6 6 0 1 1-12 0 6 6 0 1 1 12 0',
    moon: 'M63 16a35 35 0 1 0 21 51A32 32 0 0 1 63 16Z M68 27l4 10 10 4-10 4-4 10-4-10-10-4 10-4Z',
    ice: 'M50 10V90M16 30l68 40M16 70l68-40M39 18l11 11 11-11M39 82l11-11 11 11M17 43l15-4-4-15M72 76l-4-15 15-4M17 57l15 4-4 15M72 24l-4 15 15 4',
    voice: 'M15 44v12m10-24v36m10-48v60m10-40v20m10-32v44m10-55v66m10-48v30m10-19v8',
    mute: 'M16 42h14l20-16v48L30 58H16ZM63 40l20 20m0-20L63 60',
    bond: 'M50 50C-1 116-1-16 50 50S101-16 50 50Z M50 14l8 13-8 9-8-9ZM50 86l8-13-8-9-8 9Z',
    compass: 'M50 8v11m0 62v11M8 50h11m62 0h11M82 50a32 32 0 1 1-64 0 32 32 0 1 1 64 0 M70 23L57 56 30 77 43 44ZM43 44l14 12',
    star: 'M50 9Q54 44 87 50Q54 56 50 91Q46 56 13 50Q46 44 50 9ZM20 16l60 68M80 16L20 84',
    fracture: 'M45 10L20 37l8 31 18 18-3-24 13-10-17-8ZM59 12l20 25-7 32-18 17 2-20 13-15-16-11Z',
    warning: 'M50 14L88 79H12ZM50 37V57M50 66v2',
};
const ink = { eye:'#d5b3ff', moon:'#b5baff', ice:'#92e3ff', voice:'#96deff', mute:'#ffb49a', bond:'#ff9ec8', compass:'#ffd093', star:'#ffe29c', fracture:'#ff888c', warning:'#ffb77a' };
const spells = {
    hypnosis:'eye', paralysis:'ice', shift:'eye', phantom:'moon', lapse:'fracture', dream:'moon',
    dread:'warning', tether:'bond', veil:'moon', echo:'voice', whisper:'voice', empathy:'bond',
    mirror:'ice', tongues:'voice', silence:'mute', truth:'star',
};
export const spellSign = (key, ok) => ok ? spells[key] : 'fracture';

export function storySign(notes, from, to) {
    // The existing full-size banner gets the stage to itself.
    if (notes.some(n => ['goal_done', 'level', 'stage'].includes(n.kind))) return [];
    if (notes.some(n => n.kind === 'risk' && n.hit)) return ['warning'];
    if (to?.trim() && from?.trim().toLowerCase() !== to.trim().toLowerCase()) return ['compass', to];
    if (notes.some(n => ['route','tier'].includes(n.kind))) return ['bond'];
    if (notes.some(n => n.kind === 'status' && n.id === 'asleep')) return ['moon'];
    return [];
}

let active;
export function clearSign() {
    document.querySelector('.et-cue')?.remove();
    active?.remove();
    active = null;
}
export function showSign(kind, caption = '') {
    if (!Object.hasOwn(symbols, kind)) return;
    clearSign();
    const el = document.createElement('div');
    active = el;
    el.className = 'eg-flourish';
    el.dataset.kind = kind;
    el.setAttribute('aria-hidden', 'true');
    el.style.setProperty('--ink', ink[kind]);
    const sparks = Array.from({ length: 16 }, (_, i) =>
        `<i style="--angle:${i * 22.5}deg;--reach:${i % 2 ? 68 : 91}px;--delay:${i % 3 * 45}ms"></i>`).join('');
    el.innerHTML = `<div class="eg-seal">${sparks}
        <svg viewBox="0 0 160 160" fill="none" stroke="currentColor">
            <g class="eg-orbit"><circle cx="80" cy="80" r="68" stroke-dasharray="86 20.814"/>
            <circle cx="80" cy="80" r="61" stroke-dasharray="1 6.985" stroke-width="4"/>
            <path d="M80 2l6 10-6 10-6-10ZM80 158l6-10-6-10-6 10ZM2 80l10-6 10 6-10 6ZM158 80l-10-6-10 6 10 6Z" fill="currentColor"/></g>
            <circle cx="80" cy="80" r="53" opacity=".55"/>
            <path class="eg-rune" transform="translate(30 30)" d="${symbols[kind]}" pathLength="1" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
        </svg></div>`;
    if (caption) {
        const label = document.createElement('strong');
        label.textContent = caption;
        el.append(label);
    }
    document.body.append(el);
    setTimeout(() => { if (active === el) clearSign(); }, 1650);
}

const rolls = { crit:'#ffd276', success:'#a3ceff', near:'#ffac64', fail:'#ee8d9f', disaster:'#ff525e' };
export function rollSign(outcome) {
    const tray = document.querySelector('dialog[open].eg-roll-dialog .eg-dice, #eg-check[open] .eg-dice');
    if (!tray || !Object.hasOwn(rolls, outcome)) return;
    tray.querySelector('.eg-rays')?.remove();
    const rays = document.createElement('div');
    rays.className = 'eg-rays';
    rays.dataset.outcome = outcome;
    rays.style.setProperty('--ink', rolls[outcome]);
    rays.setAttribute('aria-hidden', 'true');
    tray.prepend(rays);
    setTimeout(() => rays.remove(), 1150);
}
