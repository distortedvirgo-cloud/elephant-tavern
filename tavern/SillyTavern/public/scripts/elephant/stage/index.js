/*
 * Elephant Stage — the mobile face of Elephant Tavern.
 *
 *  • a mobile shell over SillyTavern: compact header, hub of sections, sheets,
 *    Android back-button handling;
 *  • a living stage: the scene (mood, weather, time, place) is read from the
 *    story and drives colours, backdrop, particles, screen shake and haptics;
 *  • automatic illustrations through NanoGPT: character portraits and POV
 *    shots from {{user}}'s eyes, attached to the messages.
 *
 * Only SillyTavern.getContext() and a couple of stable utils are used.
 */
import { castHints, cleanDirection, directionPrompt, numberedLines, readReport } from '../voices/direction.js';
import { MODULE, ctx, toast, log, listProfiles, hasHelper, callHelper, loadHelperModels, memoryState, currentCharacter, haptic, inApp, whenRevealed } from './helper.js';
import { Effects, AMBIENT_PRESETS } from './effects.js';
import { MOODS, MOOD_IDS, heuristicScene, sceneEvents, scenePrompt, parseSceneJson, ambientFor, describeScene } from './scene.js';
import { currentImage, messageKey, paintEnvironment, recalledScene, rememberScene, showBackdrop } from './environment.js';
import { visibleText } from './visible.js';
import * as SND from './sound.js';
import { mountUpdates } from './updates.js';
import { bindReplay, mountSamples, stopDepth } from '../voices/depth.js';
import { installReadingMode } from './reading.js';
import { SIZES, loadModels, visualDna, personaLook, personaKey, buildPrompt, generateImage, attachToMessage } from './imagegen.js';

const $ = (...a) => globalThis.jQuery(...a);

const NEGATIVE_V1 = 'worst quality, low quality, score_1, score_2, score_3, artist name, blurry, jpeg artifacts, bad anatomy, bad hands, extra digits, watermark';
/* Anima on NanoGPT is the tuned/fast build: score_* tags push it into "slop"; anatomy and 3D words do the work. */
const NEGATIVE_V2 = 'worst quality, low quality, artist name, blurry, jpeg artifacts, chromatic aberration, bad anatomy, bad hands, extra digits, fused fingers, extra limbs, deformed, 3d, photorealistic, watermark';

const DEFAULTS = {
    shell: true,
    readingMode: false,
    effects: true,
    separateVoices: true,
    autoPace: true,
    paceStyle: 'balanced',
    sceneObjects: true,
    storyArt: true,
    wordDepth: true,
    intensity: 1,
    sound: true,
    soundVol: 0.6,
    soundAmbient: true,
    haptics: true,
    shake: true,
    sceneLLM: true,
    lockMood: '',
    helperModel: '',
    helperProfile: '',
    allowMainModel: false,
    keepAwake: false,
    backdrop: true,
    backdropDim: 0.55,
    images: {
        enabled: false,
        model: 'anima/text-to-image',
        auto: 'scene',      // off | scene | every
        every: 8,
        mode: 'auto',  // auto (pov when the player is in the action, else a wide shot) | pov | scene | portrait
        size: 'auto',
        style: 'csr',       // csr | bold | flat | vivid | glossy | glossy_plump | glossy_soft | western | comic | semireal | anime | art | custom
        artist: '',         // optional "@artist" for a specific look
        useAvatarReference: true,
        hires: true,        // 1.5K output: sharper details and anatomy
        stylePrefix: 'masterpiece, best quality',
        negative: NEGATIVE_V2,
        steps: '',
        scale: '',
    },
    dna: {},
};

// ------------------------------------------------------------------ settings

export function S() {
    const es = ctx().extensionSettings;
    es[MODULE] ??= structuredClone(DEFAULTS);
    const s = es[MODULE];
    for (const [k, v] of Object.entries(DEFAULTS)) {
        if (s[k] === undefined) s[k] = structuredClone(v);
        else if (v && typeof v === 'object' && !Array.isArray(v)) {
            for (const [k2, v2] of Object.entries(v)) if (s[k][k2] === undefined) s[k][k2] = structuredClone(v2);
        }
    }
    // 0.9.3: style presets and the anatomy-aware negative.
    if (s.images.negative === NEGATIVE_V1) s.images.negative = NEGATIVE_V2;
    if (s.images.style === undefined) s.images.style = !s.images.stylePrefix || s.images.stylePrefix === 'masterpiece, best quality' ? 'western' : 'custom';
    // 0.9.6: the anime default gave way to the western digital-art look (once; a later choice stays).
    if (!s.images.westernMigrated) { if (s.images.style === 'anime') s.images.style = 'western'; s.images.westernMigrated = true; }
    // 0.9.7: the glossy look from the user's references became the default.
    // 1.4.2: the default look moved to "bold" (taller, adult proportions); only an untouched default is switched
    if (!s.images.csrMigrated) { if (['bold', 'glossy'].includes(s.images.style) && !s.images.artist) s.images.style = 'csr'; s.images.csrMigrated = true; s.images.boldMigrated = true; }
    if (!s.images.boldMigrated) { if (s.images.style === 'glossy' && !s.images.artist) s.images.style = 'bold'; s.images.boldMigrated = true; }
    s.dnaTag ??= {};
    s.dnaAvatar ??= {};
    s.personaLook ??= {};
    s.images.duo ??= true;
    if (!s.images.glossyMigrated) { if (['anime', 'western'].includes(s.images.style)) s.images.style = 'glossy'; s.images.glossyMigrated = true; }
    // 0.9: "alternate" (POV/portrait in turns) became "auto" (the frame follows the scene).
    if (s.images.mode === 'alternate') s.images.mode = 'auto';
    // 0.5: Anima is the default image model — move untouched old defaults over.
    if (!s.images.animaMigrated) {
        if (!s.images.model) s.images.model = 'anima/text-to-image';
        if (s.images.stylePrefix === 'masterpiece, best quality, cinematic lighting, highly detailed') s.images.stylePrefix = DEFAULTS.images.stylePrefix;
        if (s.images.negative === 'lowres, bad anatomy, bad hands, extra fingers, text, watermark, signature, blurry') s.images.negative = DEFAULTS.images.negative;
        s.images.animaMigrated = true;
    }
    return s;
}

const save = () => ctx().saveSettingsDebounced();

function getPath(obj, path) { return path.split('.').reduce((o, k) => o?.[k], obj); }
function setPath(obj, path, value) {
    const keys = path.split('.');
    const last = keys.pop();
    const target = keys.reduce((o, k) => (o[k] ??= {}), obj);
    target[last] = value;
}

/** Per-chat stage memory. */
function chatData() {
    const meta = ctx().chatMetadata;
    if (!meta) return null;
    meta[MODULE] ??= { scene: null, lastImageAt: -1, imageCount: 0, sceneImage: '' };
    return meta[MODULE];
}

// ------------------------------------------------------------------ state

const effects = new Effects();
let scene = heuristicScene('');
let shellOn = false;
let reading;
let refreshUpdate;
let imageBusy = null;
const playedEvents = new Map(); // mesId -> Set(events) already shown during streaming
let streamCursor = 0;
let lastStreamCheck = 0;

const mobileQuery = globalThis.matchMedia('(max-width: 1000px)');
const shouldShell = () => S().shell && (inApp() || mobileQuery.matches);

// ------------------------------------------------------------------ DOM: shell

function buildShell() {
    if (document.getElementById('et-header')) return;

    const backdrop = $(`
        <div id="et-backdrop" aria-hidden="true">
            <div class="et-bd-gradient"></div>
            <img class="et-bd-img et-bd-a" alt="">
            <img class="et-bd-img et-bd-b" alt="">
            <div class="et-bd-vignette"></div>
            <div class="et-bd-flash"></div>
        </div>`);
    $('body').prepend(backdrop);
    effects.mount(backdrop[0]);

    const header = $(`
        <header id="et-header">
            <button class="et-hb" data-et-act="hub" aria-label="Меню"><i class="fa-solid fa-grip"></i></button>
            <div class="et-who" data-et-act="char">
                <div class="et-ava-wrap"><img class="et-ava" alt=""><span class="et-ava-ring"></span></div>
                <div class="et-who-text">
                    <div class="et-name-row"><div class="et-name">Elephant Tavern</div><span class="et-condition-chips"></span></div>
                    <div class="et-sub" data-et-act="scene"><span class="et-scene"></span></div>
                </div>
            </div>
            <button class="et-hb et-hb-cam" data-et-act="image" aria-label="Картинка сцены"><i class="fa-solid fa-camera-retro"></i></button>
            <button class="et-hb" data-et-act="chars" aria-label="Персонажи"><i class="fa-solid fa-address-book"></i></button>
        </header>`);
    $('body').append(header);

    $('body').append('<div id="et-scrim"></div>');
    $('body').append(buildHub());
    $('body').append(buildSceneSheet());
    $('body').append('<section class="et-sheet" id="et-sheet-stage"><div class="et-grip"></div><div class="et-sheet-body"></div></section>');
    $('body').append('<section class="et-sheet et-sheet-tall et-menu-sheet" id="et-sheet-chars"><div class="et-grip"></div><div class="et-sheet-body"></div></section>');
    $('body').append(buildAppSheet());
    const app = document.getElementById('et-sheet-app');
    if (app) {
        refreshUpdate = mountUpdates(app.querySelector('.et-app-updates'), () => openSheet('app'));
        bindSettings($(app));
    }

    $(document).on('click', '[data-et-act]', onAction);
    $('#et-scrim').on('click', closeSheets);
    enableSheetSwipe();
    // Track SillyTavern's panels: the menu button turns into a close button while one is open.
    new MutationObserver(records => {
        if (records.some(record => record.target.classList.contains('drawer-content'))) syncDrawerState();
    }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['class'] });
    fitHeader(header[0]);
    header.find('.et-ava').on('error', function () {
        $(this).hide().parent().addClass('et-monogram');
    }).on('load', function () {
        $(this).show().parent().removeClass('et-monogram');
    });
}

// Android text zoom can enlarge even pixel-sized text. Measure the contents
// instead of squeezing the name to zero when status icons wrap onto a new row.
function fitHeader(header) {
    if (typeof ResizeObserver !== 'function') return;
    const text = header.querySelector('.et-who-text');
    const name = header.querySelector('.et-name');
    const observer = new ResizeObserver(entries => {
        for (const { target, contentRect } of entries) {
            if (target === name) {
                header.classList.toggle('et-large-type', contentRect.height > 24);
                continue;
            }
            const height = Math.ceil(contentRect.height) + 10;
            const size = height > 48 ? height + 'px' : '';
            const style = document.body.style;
            if (size !== style.getPropertyValue('--et-header-h')) style.setProperty('--et-header-h', size);
        }
    });
    observer.observe(text);
    observer.observe(name);
}

const SECTIONS = [
    { id: 'chars', icon: 'fa-address-book', label: 'Персонажи', drawer: '#rightNavHolder', then: '#rm_button_characters' },
    { id: 'api', icon: 'fa-plug', label: 'Подключение', drawer: '#sys-settings-button' },
    { id: 'preset', icon: 'fa-sliders', label: 'Пресет ИИ', drawer: '#ai-config-button' },
    { id: 'format', icon: 'fa-font', label: 'Формат', drawer: '#advanced-formatting-button' },
    { id: 'lore', icon: 'fa-book-atlas', label: 'Лорбуки', drawer: '#WI-SP-button' },
    { id: 'persona', icon: 'fa-face-smile', label: 'Персона', drawer: '#persona-management-button' },
    { id: 'memory', icon: 'fa-brain', label: 'Память', action: () => openMemory() },
    { id: 'scene', icon: 'fa-clapperboard', label: 'Кадр и фон', action: () => openSheet('scene') },
    { id: 'stage', icon: 'fa-wand-magic-sparkles', label: 'Сцена и оформление', action: () => openStageSettings() },
    { id: 'bg', icon: 'fa-panorama', label: 'Фоны', drawer: '#backgrounds-button' },
    { id: 'ext', icon: 'fa-cubes', label: 'Расширения', drawer: '#extensions-settings-button' },
    { id: 'ui', icon: 'fa-palette', label: 'Интерфейс', drawer: '#user-settings-button' },
    { id: 'app', icon: 'fa-mobile-screen-button', label: 'Приложение', action: () => openSheet('app'), appOnly: true },
];

function menuHeading(title) {
    return `<div class="et-menu-heading"><h2>${title}</h2>
        <button data-et-act="closemenu" aria-label="Закрыть"><i class="fa-solid fa-xmark"></i></button></div>`;
}

function buildHub() {
    const destinations = ['chars','scene','memory','stage'];
    const library = ['persona','lore'];
    const sections = SECTIONS.filter(s => !s.appOnly || inApp());
    const tile = s => `<button class="et-tile" data-et-act="section" data-et-section="${s.id}">
        <i class="fa-solid ${s.icon}"></i><span>${s.label}</span></button>`;
    return `
        <section class="et-sheet et-menu-sheet" id="et-sheet-hub">
            <div class="et-grip"></div>
            <div class="et-sheet-body">
                ${menuHeading('Таверна')}
                <button type="button" class="et-up-link" hidden><i class="fa-solid fa-arrow-down" aria-hidden="true"></i><span></span></button>
                <div class="et-hub-quick">
                    <button class="et-pill" data-et-act="newchat"><i class="fa-solid fa-plus"></i> Новый чат</button>
                    <button class="et-pill" data-et-act="chatlist"><i class="fa-solid fa-clock-rotate-left"></i> Чаты</button>
                </div>
                <div class="et-tiles">${sections.filter(s => destinations.includes(s.id)).map(tile).join('')}</div>
                <details class="et-menu-group"><summary>Создание, персона и лор</summary>
                    <div class="et-menu-settings et-hub-library">${sections.filter(s => library.includes(s.id)).map(tile).join('')}</div>
                </details>
                <details class="et-menu-group"><summary>Действия с чатом</summary>
                <div class="et-hub-quick">
                    <button class="et-pill" data-et-act="stopt" data-opt="option_continue"><i class="fa-solid fa-forward"></i> Продолжить</button>
                    <button class="et-pill" data-et-act="stopt" data-opt="option_regenerate"><i class="fa-solid fa-rotate"></i> Заново</button>
                    <button class="et-pill" data-et-act="stopt" data-opt="option_impersonate"><i class="fa-solid fa-user-pen"></i> Написать за меня</button>
                    <button class="et-pill" data-et-act="stopt" data-opt="option_delete_mes"><i class="fa-solid fa-trash-can"></i> Удалить сообщения</button>
                    <button class="et-pill" data-et-act="stopt" data-opt="option_toggle_AN"><i class="fa-solid fa-note-sticky"></i> Заметка автора</button>
                    <button class="et-pill" data-et-act="exportchat"><i class="fa-solid fa-file-export"></i> Выгрузить чат</button>
                </div>
                </details>
                <details class="et-menu-group"><summary>Настройки таверны</summary>
                    <div class="et-menu-settings">${sections.filter(s => !destinations.includes(s.id) && !library.includes(s.id)).map(tile).join('')}</div>
                </details>
                <button type="button" class="et-hub-cost" data-et-act="section" data-et-section="stage"></button>
            </div>
        </section>`;
}

function buildSceneSheet() {
    const moods = Object.entries(MOODS).map(([id, m]) =>
        `<button class="et-mood-btn" data-et-act="lockmood" data-mood="${id}" style="--m:${m.accent}"><span>${m.label}</span></button>`).join('');
    return `
        <section class="et-sheet et-menu-sheet" id="et-sheet-scene">
            <div class="et-grip"></div>
            <div class="et-sheet-body">
                ${menuHeading('Кадр и фон')}
                <div class="et-scene-card">
                    <div class="et-scene-big"></div>
                    <div class="et-scene-meta"></div>
                </div>
                <div class="et-row">
                    <button class="et-btn" data-et-act="gen" data-mode="auto"><i class="fa-solid fa-clapperboard"></i> Кадр</button>
                    <button class="et-btn" data-et-act="gen" data-mode="pov"><i class="fa-solid fa-eye"></i> POV</button>
                    <button class="et-btn" data-et-act="gen" data-mode="scene"><i class="fa-solid fa-panorama"></i> Общий план</button>
                </div>
                <div class="et-row">
                    <button class="et-btn et-btn-ghost" data-et-act="rescene"><i class="fa-solid fa-rotate"></i> Перечитать сцену</button>
                </div>
                <h4 class="et-h">Закрепить настроение</h4>
                <div class="et-moods">
                    <button class="et-mood-btn" data-et-act="lockmood" data-mood="" style="--m:#ffffff"><span>Авто</span></button>
                    ${moods}
                </div>
            </div>
        </section>`;
}

function buildAppSheet() {
    if (!inApp()) return '';
    return `
        <section class="et-sheet et-menu-sheet" id="et-sheet-app">
            <div class="et-grip"></div>
            <div class="et-sheet-body">
                ${menuHeading('Приложение')}
                <div class="et-app-updates"></div>
                <div class="et-list">
                    <button class="et-li" data-et-act="backup"><i class="fa-solid fa-box-archive"></i><span>Сохранить бэкап<small>Персонажи, чаты, настройки и ключи — одним zip</small></span></button>
                    <button class="et-li" data-et-act="restore"><i class="fa-solid fa-upload"></i><span>Восстановить из бэкапа<small>Подходит и zip папки data от SillyTavern с ПК</small></span></button>
                    <label class="et-li et-li-toggle"><i class="fa-solid fa-sun"></i><span>Не гасить экран<small>Пока приложение открыто</small></span><input type="checkbox" data-et-key="keepAwake"></label>
                    <button class="et-li" data-et-act="restart"><i class="fa-solid fa-power-off"></i><span>Перезапустить сервер</span></button>
                    <button class="et-li" data-et-act="log"><i class="fa-solid fa-terminal"></i><span>Лог сервера</span></button>
                </div>
                <div class="et-app-info"></div>
                <pre class="et-log" hidden></pre>
            </div>
        </section>`;
}

// ------------------------------------------------------------------ sheets & drawers

function openSheet(name) {
    closeSheets(true);
    const el = document.getElementById(`et-sheet-${name}`);
    if (!el) return;
    if (name === 'scene') renderSceneSheet();
    if (name === 'app') renderAppSheet();
    if (name === 'hub') {
        el.querySelectorAll('.et-menu-group').forEach(group => { group.open = false; });
        el.querySelector('.et-sheet-body').scrollTop = 0;
        markHub();
        const cost = globalThis.ElephantCore?.cost;
        if (cost) {
            $('.et-hub-cost').html(cost.summaryHtml());
            cost.readBalance().then(() => $('.et-hub-cost').html(cost.summaryHtml()));
        }
    }
    if (name === 'chars') renderCharsSheet();
    el.classList.add('et-open');
    document.body.classList.add('et-sheet-open');
    haptic('tick');
}

function closeSheets(silent) {
    const open = document.querySelectorAll('.et-sheet.et-open');
    open.forEach(el => el.classList.remove('et-open'));
    document.body.classList.remove('et-sheet-open');
    return open.length > 0 && !silent;
}

function enableSheetSwipe() {
    let startY = 0;
    let sheet = null;
    document.addEventListener('touchstart', (e) => {
        const grip = e.target.closest?.('.et-sheet .et-grip, .et-sheet-body');
        const s = e.target.closest?.('.et-sheet.et-open');
        if (!grip || !s) return;
        const body = s.querySelector('.et-sheet-body');
        if (!e.target.closest('.et-grip') && body.scrollTop > 0) return;
        sheet = s;
        startY = e.touches[0].clientY;
    }, { passive: true });
    document.addEventListener('touchmove', (e) => {
        if (!sheet) return;
        const dy = e.touches[0].clientY - startY;
        if (dy > 0) sheet.style.transform = `translateY(calc(-100% + ${dy}px))`;
    }, { passive: true });
    document.addEventListener('touchend', (e) => {
        if (!sheet) return;
        const dy = e.changedTouches[0].clientY - startY;
        sheet.style.transform = '';
        if (dy > 90) closeSheets();
        sheet = null;
    });
}

function openDrawer(selector, then) {
    const $d = $(selector);
    if (!$d.length) return;
    const $content = $d.find('.drawer-content').first();
    if (!$content.hasClass('openDrawer')) $d.find('.drawer-toggle').first().trigger('click');
    if (then) setTimeout(() => $(then).trigger('click'), 60);
}

/** Closes every open SillyTavern panel (they have no visible close button in the app shell). */
function closeDrawers() {
    $('.drawer-content.openDrawer').each(function () {
        $(this).closest('.drawer').find('.drawer-toggle').first().trigger('click');
    });
    setTimeout(syncDrawerState, 350);
}

let drawerSyncQueued = false;
function syncDrawerState() {
    if (drawerSyncQueued) return;
    drawerSyncQueued = true;
    requestAnimationFrame(() => {
        drawerSyncQueued = false;
        const open = document.querySelector('.drawer-content.openDrawer') !== null;
        if (document.body.classList.contains('et-drawer-open') !== open) document.body.classList.toggle('et-drawer-open', open);
    });
}

/** Our own character picker: big rows, search, recent first. */
function renderCharsSheet() {
    const c = ctx();
    const list = (c.characters ?? []).map((ch, idx) => ({ ch, idx }))
        .sort((a, b) => (Number(b.ch.date_last_chat) || 0) - (Number(a.ch.date_last_chat) || 0));
    const esc = (t) => String(t ?? '').replace(/[&<>"']/g, x => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[x]));
    const blurb = (ch) => {
        const notes = String(ch.data?.creator_notes || ch.creatorcomment || '').split('\n').find(l => l.trim() && !/^Создано в Elephant/.test(l)) || '';
        const src = notes || String(ch.description || ch.data?.description || '');
        return src.replace(/\{\{char\}\}/g, ch.name).replace(/\s+/g, ' ').slice(0, 90);
    };
    const rows = list.map(({ ch, idx }) => `
        <div class="et-char ${String(c.characterId) === String(idx) ? 'et-on' : ''}" data-idx="${idx}" data-name="${esc(ch.name.toLowerCase())}">
            <button type="button" class="et-pick" data-et-act="pickchar" data-idx="${idx}"><img src="${ch.avatar && ch.avatar !== 'none' ? c.getThumbnailUrl('avatar', ch.avatar) : 'img/ai4.png'}" alt="" loading="lazy">
            <span class="et-char-text"><b>${esc(ch.name)}</b><small>${esc(blurb(ch))}</small></span></button>
            <button class="et-char-edit" data-et-act="editchar" data-idx="${idx}" aria-label="Редактировать ${esc(ch.name)}"><i class="fa-solid fa-pen"></i></button>
        </div>`).join('');
    const body = document.querySelector('#et-sheet-chars .et-sheet-body');
    body.innerHTML = `
        ${menuHeading('Персонажи')}
        <div class="et-row">
            <button class="et-btn" data-et-act="newchar"><i class="fa-solid fa-wand-magic-sparkles"></i> Создать</button>
            <button class="et-btn et-btn-ghost" data-et-act="importchar"><i class="fa-solid fa-file-import"></i> Импорт</button>
        </div>
        <div class="et-row">
            <button class="et-btn et-btn-ghost" data-et-act="importchat"><i class="fa-solid fa-box-open"></i> Загрузить чат из файла</button>
        </div>
        ${list.length > 6 ? '<input class="text_pole et-char-search" type="search" placeholder="Найти персонажа" aria-label="Найти персонажа">' : ''}
        <p hidden class="et-no-chars" role="status">Никого не нашли. Попробуй другое имя.</p>
        <div class="et-chars">${rows || '<p class="et-note">Пока никого. Создай персонажа или импортируй карточку.</p>'}</div>
        <button class="et-btn et-btn-ghost et-chars-more" data-et-act="allchars"><i class="fa-solid fa-sliders"></i> Теги, папки и группы</button>`;
    $(body).find('.et-char-search').on('input', function () {
        const q = this.value.trim().toLowerCase();
        let count = 0;
        $(body).find('.et-char').each(function () {
            this.hidden = !this.dataset.name.includes(q);
            if (!this.hidden) count++;
        });
        body.querySelector('.et-no-chars').hidden = count > 0;
    });
}

function openMemory() {
    openDrawer('#extensions-settings-button');
    setTimeout(() => {
        const $em = $('#elephant_memory_settings');
        if (!$em.length) return toast().info('Elephant Memory не загружено');
        const $content = $em.find('.inline-drawer-content').first();
        if (!$content.is(':visible')) $em.find('.inline-drawer-toggle').first().trigger('click');
        // scrollIntoView would also scroll the fixed page itself; scroll the drawer only.
        const scroller = $em.closest('.drawer-content')[0];
        if (scroller) scroller.scrollTo({ top: $em[0].getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop - 8, behavior: 'smooth' });
    }, 250);
}

/** Android back button: close the top-most thing, return false to leave the app. */
function handleBack() {
    if (closeSheets()) return true;

    const dialog = document.querySelector('dialog.popup[open], dialog[open]');
    if (dialog) {
        const cancel = dialog.querySelector('.popup-button-cancel, .popup-button-close, [data-result="0"]');
        if (cancel) cancel.click();
        else dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        return true;
    }
    const zoomed = $('.zoomed_avatar:visible');
    if (zoomed.length) { zoomed.find('.dragClose').trigger('click'); zoomed.remove(); return true; }
    if ($('#options').is(':visible')) { $('#options').hide(); return true; }
    if ($('#extensionsMenu').is(':visible')) { $('#extensionsMenu').fadeOut(150); return true; }

    const editing = $('#chat .mes_edit_cancel:visible').first();
    if (editing.length) { editing.trigger('click'); return true; }

    const open = $('.drawer-content.openDrawer').filter(':visible');
    if (open.length) {
        open.last().closest('.drawer').find('.drawer-toggle').first().trigger('click');
        return true;
    }
    if ($('#character_popup').is(':visible')) { $('#character_cross').trigger('click'); return true; }
    return reading?.wake() || false;
}

function markHub() {
    const offline = $('#send_form').hasClass('no-connection');
    const api = document.querySelector('#et-sheet-hub [data-et-section="api"]');
    if (api) {
        api.classList.toggle('et-attn', offline);
        const heading = api.closest('details')?.querySelector('summary');
        if (heading) heading.textContent = offline ? 'Подключение и настройки' : 'Настройки таверны';
    }
}

// ------------------------------------------------------------------ actions

async function onAction(e) {
    const el = e.currentTarget;
    let act = el.dataset.etAct;
    // While a SillyTavern panel is open, the menu button is its close button.
    if (act === 'hub' && document.body.classList.contains('et-drawer-open')) act = 'closedrawers';
    switch (act) {
        case 'hub': return document.getElementById('et-sheet-hub').classList.contains('et-open') ? closeSheets() : openSheet('hub');
        case 'closemenu': return closeSheets();
        case 'scene': e.stopPropagation(); return openSheet('scene');
        case 'char':
            if (e.target.closest('.et-sub')) return; // the scene line has its own action
            if (ctx().characterId === undefined && !ctx().groupId) return openSheet('chars');
            // In game mode the avatar opens the character's relationship card.
            if (globalThis.ElephantGame?.isActive?.() && !ctx().groupId) return globalThis.ElephantGame.openCard();
            return openDrawer('#rightNavHolder', '#rm_button_selected_ch');
        case 'chars': return openSheet('chars');
        case 'pickchar': {
            const idx = Number(el.dataset.idx);
            closeSheets(true);
            closeDrawers();
            if (String(ctx().characterId) !== String(idx)) await ctx().selectCharacterById(idx);
            return;
        }
        case 'editchar': {
            e.stopPropagation();
            const idx = Number(el.dataset.idx);
            closeSheets(true);
            if (String(ctx().characterId) !== String(idx)) await ctx().selectCharacterById(idx);
            return openDrawer('#rightNavHolder', '#rm_button_selected_ch');
        }
        case 'newchar': closeSheets(true); return globalThis.ElephantCore?.forge?.open?.();
        case 'importchar': closeSheets(true); return $('#character_import_file').trigger('click');
        case 'allchars': closeSheets(true); return openDrawer('#rightNavHolder', '#rm_button_characters');
        case 'closedrawers': return closeDrawers();
        case 'exportchat': closeSheets(true); return globalThis.ElephantCore?.transfer?.exportCurrentChat();
        case 'importchat': closeSheets(true); return globalThis.ElephantCore?.transfer?.pickBundle();
        case 'image': return quickImage();
        case 'section': {
            const sec = SECTIONS.find(s => s.id === el.dataset.etSection);
            if (sec?.id === 'chars') return openSheet('chars');
            closeSheets(true);
            if (el.classList.contains('et-hub-cost')) return openStageSettings('#ecost_settings');
            if (sec?.action) return sec.action();
            if (sec?.drawer) return openDrawer(sec.drawer, sec.then);
            return;
        }
        case 'newchat': closeSheets(true); return $('#option_start_new_chat').trigger('click');
        case 'chatlist': closeSheets(true); return $('#option_select_chat').trigger('click');
        case 'options': closeSheets(true); return $('#options_button').trigger('click');
        // SillyTavern's ≡ menu items, run directly (the ≡ button itself is hidden in the shell).
        case 'stopt': closeSheets(true); return $(`#${el.dataset.opt}`).trigger('click');
        case 'lockmood':
            S().lockMood = el.dataset.mood || '';
            save();
            applyScene(scene, { events: false });
            renderSceneSheet();
            return;
        case 'rescene': closeSheets(); return readScene(lastCharMessageId(), { force: true });
        case 'gen': closeSheets(); return generateFor(lastCharMessageId(), el.dataset.mode);
        case 'backup': return globalThis.ElephantApp?.exportBackup();
        case 'restore': {
            const ok = await ctx().Popup.show.confirm('Восстановить из бэкапа?', 'Текущие данные будут заменены содержимым архива. Сервер перезапустится.');
            if (ok) globalThis.ElephantApp?.importBackup();
            return;
        }
        case 'restart': return globalThis.ElephantApp?.restartServer();
        case 'log': {
            const pre = document.querySelector('#et-sheet-app .et-log');
            pre.hidden = !pre.hidden;
            if (!pre.hidden) { pre.textContent = globalThis.ElephantApp?.serverLog() || ''; pre.scrollTop = pre.scrollHeight; }
            return;
        }
        default:
    }
}

// ------------------------------------------------------------------ header

function updateHeader() {
    if (!shellOn) return;
    const ch = currentCharacter();
    const $h = $('#et-header');
    $h.find('.et-name').text(ch?.name || 'Elephant Tavern');
    const $ava = $h.find('.et-ava');
    // Re-setting the same src makes some WebViews reload the image and blink.
    const initial = ch?.name?.match(/[\p{L}\p{N}]/u)?.[0] ?? '✦';
    $ava.parent().attr('data-initial', initial.toUpperCase());
    if (ch?.avatarUrl) {
        if ($ava.attr('src') !== ch.avatarUrl) $ava.attr('src', ch.avatarUrl);
    } else {
        $ava.removeAttr('src').hide().parent().addClass('et-monogram');
    }
    $h.toggleClass('et-no-char', !ch);
    $h.find('.et-scene').text(ch ? describeScene(scene) : '');
    $h.find('.et-hb-cam').toggleClass('et-busy', Boolean(imageBusy)).attr('aria-label', imageBusy ? 'Отменить генерацию картинки' : 'Картинка сцены').toggle(Boolean(ch));
}

function renderSceneSheet() {
    const moodId = S().lockMood || scene.mood;
    const m = Object.hasOwn(MOODS, moodId) ? MOODS[moodId] : MOODS.calm;
    $('#et-sheet-scene .et-scene-big').html(`<span>${m.icon}</span> ${m.label}`);
    const meta = [describeScene(scene) || 'место не определено', scene.source === 'llm' ? 'прочитано моделью' : 'по ключевым словам'];
    $('#et-sheet-scene .et-scene-meta').text(meta.join(' · '));
    $('#et-sheet-scene .et-mood-btn').each(function () {
        $(this).toggleClass('et-on', (this.dataset.mood || '') === (S().lockMood || ''));
    });
}

function renderAppSheet() {
    refreshUpdate?.();
    document.querySelector('#et-sheet-app .et-sheet-body').scrollTop = 0;
    try {
        const info = JSON.parse(globalThis.ElephantApp.info());
        $('#et-sheet-app .et-app-info').html(
            `Приложение ${info.app} · SillyTavern ${info.sillyTavern} · Elephant Memory ${info.elephantMemory}<br>Android ${info.android} · сервер 127.0.0.1:${info.port}`);
    } catch { /* not in app */ }
    $('#et-sheet-app [data-et-key="keepAwake"]').prop('checked', S().keepAwake);
}

// ------------------------------------------------------------------ scene → visuals

function setVars(m) {
    const r = document.documentElement.style;
    r.setProperty('--et-accent', m.accent);
    r.setProperty('--et-accent-2', m.accent2);
    r.setProperty('--et-bg-a', m.bgA);
    r.setProperty('--et-bg-b', m.bgB);
    r.setProperty('--et-glow', String(m.glow));
}

let lastMood = null;
const motionAllowed = () => effects.enabled && !effects.motion?.matches && !document.hidden;

function applyScene(next, { events = true, restoring = false } = {}) {
    // A character with powers may have set this moment's scene itself (see elephant/power).
    const override = globalThis.ElephantCore?.sceneOverride;
    if (!restoring && typeof override === 'function') next = override(next) || next;
    scene = next;
    const s = S();
    const moodId = [s.lockMood, scene.mood].find(id => Object.hasOwn(MOODS, id)) || 'calm';
    const m = MOODS[moodId];
    setVars(m);
    if (scene.tint && /^#[0-9a-f]{3,8}$/i.test(scene.tint)) {
        document.documentElement.style.setProperty('--et-accent', scene.tint);
        document.documentElement.style.setProperty('--et-accent-2', scene.tint);
    }
    document.body.dataset.etMood = moodId;
    document.body.dataset.etTime = scene.time;
    document.body.dataset.etWeather = scene.weather;
    const enabled = s.effects && s.intensity > 0;
    effects.setEnabled(enabled);
    document.body.dataset.etLight = enabled ? (scene.indoor ? 'inside' : 'outside') : 'off';
    document.body.style.setProperty('--et-light-level', String(Math.min(1, s.intensity)));
    paintEnvironment(document.getElementById('et-backdrop'), scene, enabled, !restoring && motionAllowed());
    try { globalThis.ElephantApp?.setBarColor(document.body.classList.contains('et-shell') ? '#191b1e' : m.bgA); } catch { /* */ }

    if (enabled) {
        const layers = scene.particles ? (scene.particles === 'none' ? [] : [scene.particles]) : ambientFor({ ...scene, mood: moodId });
        effects.setAmbient(layers, s.intensity * (0.6 + (scene.intensity ?? 0.5) * 0.6));
    }
    if (moodId !== lastMood) {
        if (!restoring && !document.hidden && lastMood && s.haptics && m.haptic) haptic(m.haptic);
        lastMood = moodId;
    }
    SND.setScene({ ...scene, mood: moodId });
    if (events) playEvents(scene.events || []);
    updateHeader();
}

let lastImpact = -Infinity;
function flash(color, ms = 420) {
    if (!motionAllowed() || performance.now() - lastImpact < 650) return;
    lastImpact = performance.now();
    const el = document.querySelector('#et-backdrop .et-bd-flash');
    if (!el) return;
    el.style.background = color;
    el.classList.remove('et-go');
    void el.offsetWidth;
    el.style.setProperty('--et-flash-ms', `${ms}ms`);
    el.classList.add('et-go');
}

function shake(strength = 'normal') {
    if (!motionAllowed() || !S().shake) return;
    const el = document.getElementById('sheld');
    if (!el) return;
    el.classList.remove('et-shake', 'et-shake-hard');
    void el.offsetWidth;
    el.classList.add(strength === 'hard' ? 'et-shake-hard' : 'et-shake');
}

/** A blade's arc across the screen. */
function slash() {
    if (!motionAllowed()) return;
    let el = document.getElementById('et-slash');
    if (!el) { el = document.createElement('div'); el.id = 'et-slash'; document.body.appendChild(el); }
    el.style.setProperty('--et-slash-rot', `${Math.random() < 0.5 ? -24 : 24}deg`);
    el.classList.remove('et-go'); void el.offsetWidth; el.classList.add('et-go');
}

function playEvents(list, mesId = null) {
    const s = S();
    if (!s.effects || !list.length || document.hidden) return;
    const played = mesId !== null ? (playedEvents.get(mesId) ?? new Set()) : new Set();
    for (const ev of list) {
        if (played.has(ev)) continue;
        played.add(ev);
        SND.play(ev);
        if (!motionAllowed() || document.querySelector('.et-cue')) continue;
        switch (ev) {
            case 'hit': shake(); flash('rgba(255,40,40,.28)'); effects.burst('sparks'); if (s.haptics) haptic('hit'); break;
            case 'blood': effects.burst('blood'); flash('rgba(140,0,0,.25)', 400); break;
            case 'explosion': shake('hard'); flash('rgba(255,194,139,.45)', 700); effects.burst('sparks'); if (s.haptics) haptic('rumble'); break;
            case 'lightning': flash('rgba(185,201,255,.51)', 670); if (s.haptics) haptic('rumble'); break;
            case 'kiss': effects.burst('hearts'); if (s.haptics) haptic('heartbeat'); break;
            case 'magic': effects.burst('magic'); flash('rgba(170,130,255,.22)', 500); break;
            case 'fire': effects.burst('fire'); flash('rgba(255,120,30,.3)', 600); if (s.haptics) haptic('rumble'); break;
            case 'ice': effects.burst('ice'); flash('rgba(190,235,255,.35)', 500); break;
            case 'water': effects.burst('water'); flash('rgba(90,170,255,.2)', 500); break;
            case 'smoke': effects.burst('smoke'); break;
            case 'heal': effects.burst('heal'); flash('rgba(255,214,164,.18)', 700); break;
            case 'poison': effects.burst('poison'); flash('rgba(192,104,235,.2)', 700); break;
            case 'shatter': effects.burst('shatter'); shake(); flash('rgba(220,235,255,.3)', 410); if (s.haptics) haptic('hit'); break;
            case 'gunshot': flash('rgba(255,201,151,.47)', 450); shake('hard'); effects.burst('sparks'); if (s.haptics) haptic('hit'); break;
            case 'slash': slash(); if (s.haptics) haptic('tick'); break;
            case 'quake': shake('hard'); if (s.haptics) haptic('rumble'); break;
            case 'coins': effects.burst('coins'); if (s.haptics) haptic('tick'); break;
            case 'confetti': effects.burst('confetti'); if (s.haptics) haptic('tick'); break;
            case 'dark': effects.burst('dark'); flash('rgba(40,0,70,.45)', 700); break;
            case 'holy': effects.burst('holy'); flash('rgba(255,245,200,.4)', 800); break;
            case 'stars': effects.burst('stars'); flash('rgba(255,225,120,.2)', 500); break;
            case 'flashbang': flash('rgba(255,225,199,.53)', 1600); if (s.haptics) haptic('rumble'); break;
            case 'heartbeat':
                document.body.classList.remove('et-pulse'); void document.body.offsetWidth; document.body.classList.add('et-pulse');
                if (s.haptics) haptic('heartbeat');
                break;
            default:
        }
    }
    if (mesId !== null) {
        playedEvents.set(mesId, played);
        if (playedEvents.size > 12) playedEvents.delete(playedEvents.keys().next().value);
    }
}

function setBackdrop(url, reset = false) {
    const s = S();
    showBackdrop(document.getElementById('et-backdrop'), s.backdrop ? url : '', s.backdropDim, reset);
}

// ------------------------------------------------------------------ scene reading

function lastCharMessageId() {
    const chat = ctx().chat ?? [];
    for (let i = chat.length - 1; i >= 0; i--) if (!chat[i].is_user && !chat[i].is_system) return i;
    return -1;
}

let sceneSeq = 0;

// A delayed classifier or translation can outlive the original swipe.
function sceneTarget(id) {
    const c = ctx();
    const chatId = c.getCurrentChatId?.();
    const msg = c.chat?.[id];
    const text = msg?.mes, swipe = msg?.swipe_id;
    return () => msg && chatId === ctx().getCurrentChatId?.() && ctx().chat?.[id] === msg
        && msg.mes === text && msg.swipe_id === swipe && lastCharMessageId() === id;
}

async function readScene(mesId, { force = false } = {}) {
    const c = ctx();
    const msg = c.chat?.[mesId];
    if (!msg || msg.is_user) return;
    const data = chatData();
    const valid = sceneTarget(mesId);
    const s = S();
    // In game mode the existing turn report owns the scene. The quick path
    // needs just event cues, not a second mood/weather classification or save.
    if (globalThis.ElephantGame?.ownsScene?.()) {
        if (!s.effects || document.hidden) return;
        await whenRevealed();
        if (valid()) playEvents(sceneEvents(msg.mes), mesId);
        return;
    }
    const before = scene;
    const quick = heuristicScene(msg.mes, before);
    let snapshot = quick;
    let changed = false;
    if (s.sceneLLM && hasHelper(s)) {
        const seq = ++sceneSeq;
        try {
            const original = msg.mes;
            const swipe = msg.swipe_id;
            const instructions = directionPrompt(s);
            const excerpt = s.separateVoices !== false ? numberedLines(String(original), 4000) : visibleText(original);
            const out = await callHelper(s, 'You are a precise scene classifier. Output only JSON.',
                scenePrompt({ message: excerpt.slice(0, 4000), state: memoryState().slice(0, 2500), previous: before, user: c.name1, char: c.name2 }) + '\n' + instructions + castHints(original, s), instructions ? 1360 : 160, { json: true, task: 'Оформление сцены' });
            const parsed = readReport(out, text => parseSceneJson(text, before));
            await whenRevealed();
            if (!valid() || seq !== sceneSeq) return;
            if (parsed) {
                const direction = instructions && cleanDirection(parsed.direction, original);
                if (direction) {
                    msg.extra ??= {};
                    msg.extra.etDirection = direction;
                    const variant = msg.swipe_info?.[swipe ?? 0];
                    if (variant) { variant.extra ??= {}; variant.extra.etDirection = direction; }
                    globalThis.ElephantCore?.voices?.refresh?.(mesId, true);
                    c.saveChat().catch(e => log('scene save failed', e));
                }
                snapshot = parsed;
                changed = parsed.changed || parsed.location !== before.location;
                applyScene(parsed, { events: false });
                playEvents([...new Set([...(quick.events || []), ...(parsed.events || [])])], mesId);
            }
        } catch (e) {
            if (e.message !== 'no-helper') log('scene read failed', e);
        }
        if (seq !== sceneSeq) return;
    }
    if (snapshot === quick) {
        await whenRevealed();
        if (!valid()) return;
        changed = quick.mood !== before.mood;
        applyScene(quick, { events: false });
        playEvents(quick.events, mesId);
    }
    if (!valid()) return;
    if (data) {
        rememberScene(data, c.chat, mesId, snapshot);
        c.saveMetadataDebounced?.();
    }
    if (!force) maybeAutoImage(mesId, changed || scene.mood !== before.mood);
}

/** A scene read by someone else (Elephant Game's reporter) for message mesId. */
async function externalScene(raw, mesId) {
    const valid = sceneTarget(mesId);
    await whenRevealed();
    if (!valid()) return;
    const before = scene;
    const parsed = parseSceneJson(JSON.stringify(raw), before);
    if (!parsed) return;
    const changed = parsed.changed || (parsed.location && parsed.location !== before.location);
    applyScene(parsed, { events: false });
    playEvents(parsed.events, mesId);
    const data = chatData();
    if (data) {
        rememberScene(data, ctx().chat, mesId, parsed);
        ctx().saveMetadataDebounced?.();
    }
    maybeAutoImage(mesId, changed || scene.mood !== before.mood);
}

function onStreamToken(text) {
    if (typeof text !== 'string' || document.hidden) return;
    const now = Date.now();
    // Avoid reading all settings and scanning every mood on every token.
    if (now - lastStreamCheck < 900 || document.body.classList.contains('em-tr-veil')) return;
    lastStreamCheck = now;
    if (!S().effects) return;
    const visible = visibleText(text);
    if (visible.length < streamCursor) streamCursor = 0;
    if (visible.length - streamCursor < 12) return;
    // Keep a little overlap when a phrase straddles two streaming chunks.
    const start = visible.lastIndexOf('\n', Math.max(0, streamCursor - 36)) + 1;
    const events = sceneEvents(visible.slice(start));
    streamCursor = visible.length;
    const mesId = (ctx().chat?.length ?? 1) - 1;
    if (events.length) playEvents(events, mesId);
}

// ------------------------------------------------------------------ images

function pickMode() {
    const im = S().images;
    return ['pov', 'scene', 'portrait', 'auto', 'duo'].includes(im.mode) ? im.mode : 'auto';
}

function maybeAutoImage(mesId, sceneChanged) {
    const im = S().images;
    if (!im.enabled || !im.model || im.auto === 'off' || imageBusy) return;
    const data = chatData();
    if (!data) return;
    const since = mesId - (data.lastImageAt > mesId ? -1 : data.lastImageAt ?? -1);
    const every = Math.max(2, Number(im.every) || 8);
    const minGap = Math.max(2, Math.floor(every / 2));
    const due = im.auto === 'every' ? since >= every
        : (sceneChanged && since >= minGap) || since >= every * 2;
    if (due || data.lastImageAt < 0 && mesId >= 1 && im.auto === 'scene' && sceneChanged) generateFor(mesId, pickMode(), { auto: true });
}

function quickImage() {
    const id = lastCharMessageId();
    if (id < 0) return toast().info('Пока нечего рисовать — начните сцену');
    if (imageBusy) { imageBusy.abort(); return; }
    generateFor(id, pickMode());
}

async function generateFor(mesId, mode, { auto = false } = {}) {
    const s = S();
    const im = s.images;
    if (mesId < 0) return;
    if (!im.model) {
        if (!auto) { toast().info('Выберите модель картинок в «Сцена и оформление»'); openStageSettings(); }
        return;
    }
    if (imageBusy) { if (!auto) toast().info('Картинка уже рисуется'); return; }

    const controller = new AbortController();
    imageBusy = controller;
    updateHeader();
    const chatId = ctx().getCurrentChatId?.();
    const original = ctx().chat[mesId];
    const originalText = original?.mes;
    const swipe = original?.swipe_id;
    const sameTarget = () => ctx().getCurrentChatId?.() === chatId && original && ctx().chat[mesId] === original
        && original.mes === originalText && original.swipe_id === swipe;
    const checkTarget = () => {
        if (controller.signal.aborted || !sameTarget() || (auto && (!im.enabled || im.auto === 'off'))) {
            throw new DOMException('aborted', 'AbortError');
        }
    };
    // The header camera remains the cancel control for automatic illustrations.
    // Only a manually requested image gets a placeholder in the conversation.
    let $pending;
    if (!auto) {
        const chatEl = document.getElementById('chat');
        const atBottom = chatEl && chatEl.scrollHeight - chatEl.scrollTop - chatEl.clientHeight < 80;
        $pending = $('<div class="et-img-pending"><div class="et-shimmer"></div><span role="status">Подбираю кадр…</span><button class="et-x" aria-label="Отменить генерацию">✕</button></div>');
        $pending.find('.et-x').on('click', () => controller.abort());
        $(`#chat .mes[mesid="${mesId}"] .mes_block`).first().append($pending);
        if (atBottom && mesId === ctx().chat.length - 1) chatEl.scrollTo({ top:chatEl.scrollHeight, behavior:'smooth' });
    }

    const data = chatData();
    try {
        const built = await buildPrompt({ ...s, ...im, dna: s.dna, dnaTag: s.dnaTag, personaLook: s.personaLook, helperProfile: s.helperProfile, allowMainModel: s.allowMainModel }, mode, mesId, checkTarget);
        const prompt = built.prompt;
        mode = built.mode; // "auto" resolves to pov or scene here
        checkTarget();
        const shot = { portrait: 'портрет', duo: 'кадр вдвоём', scene: 'общий план', pov: 'от первого лица' };
        $pending?.find('span').text('Рисую · ' + shot[mode]);
        const size = im.size === 'auto' ? (mode === 'portrait' ? 'portrait' : 'landscape') : im.size;
        const result = await generateImage({ ...im, size }, prompt, mode, controller.signal);
        checkTarget();
        $pending?.find('span').text('Сохраняю иллюстрацию…');
        const url = await attachToMessage(mesId, result.base64, result.prompt, mode, checkTarget, { auto });
        checkTarget();
        if (data) {
            data.lastImageAt = mesId;
            data.imageCount = (data.imageCount ?? 0) + 1;
            if (url && mode !== 'portrait' && (!auto || mesId === lastCharMessageId())) {
                data.sceneImage = url;
                data.imageSource = messageKey(ctx().chat, mesId);
            }
            ctx().saveMetadataDebounced?.();
        }
        if (url && mode !== 'portrait' && (!auto || mesId === lastCharMessageId())) setBackdrop(url);
        if (!auto && s.haptics) haptic('tick');
    } catch (e) {
        if (!sameTarget()) return;
        if (e.name === 'AbortError') {
            if (!auto) toast().info('Генерация отменена');
        }
        else if (e.message === 'no-helper') toast().warning('Нужна служебная модель для промптов: выберите профиль в «Сцена и оформление» или в Elephant Memory');
        else { toast().error(e.message || String(e), 'Картинка'); log('image failed', e); }
        if (auto && data) data.lastImageAt = mesId; // do not retry on every message
    } finally {
        $pending?.remove();
        if (imageBusy === controller) {
            imageBusy = null;
            updateHeader();
        }
    }
}

// ------------------------------------------------------------------ settings sheet

// Keep the original controls and event delegation, including asynchronously
// inserted sections from other modules. Searching does not change saved state.
function settingsNavigation(body) {
    const root = body.querySelector('.et-settings');
    const heading = root.querySelector('.et-menu-heading');
    const search = document.createElement('input');
    search.type = 'search';
    search.className = 'text_pole et-settings-search';
    search.placeholder = 'Найти настройку';
    search.setAttribute('aria-label', search.placeholder);
    const empty = document.createElement('p');
    empty.setAttribute('role','status');
    empty.textContent = 'Совпадений нет. Попробуй другое слово.';
    heading.after(search, empty);
    function update() {
        const q = search.value.toLowerCase().trim();
        let hits = 0;
        for (const group of root.querySelectorAll(':scope > .et-group')) {
            const h = group.querySelector(':scope > .et-h');
            if (!h) continue;
            let toggle = h.querySelector('.et-fold');
            if (!toggle) {
                toggle = document.createElement('button');
                toggle.type = 'button';
                toggle.className = 'et-fold';
                toggle.textContent = h.textContent.replace(/^[^а-яa-z0-9]+/iu,'').trim();
                h.replaceChildren(toggle);
                toggle.onclick = () => {
                    const open = group.classList.toggle('et-expanded');
                    toggle.setAttribute('aria-expanded',String(open));
                    if (!search.value.trim()) group.dataset.open = open ? 'yes' : 'no';
                };
            }
            const matches = !q || group.textContent.toLowerCase().includes(q);
            group.classList.toggle('et-filtered', !matches);
            if (matches) hits++;
            const open = q ? matches : group.dataset.open === 'yes';
            group.classList.toggle('et-expanded', open);
            toggle.setAttribute('aria-expanded', String(open));
        }
        empty.hidden = hits !== 0;
    }
    search.oninput = update;
    new MutationObserver(update).observe(root, {childList:true});
    update();
}

async function openStageSettings(section) {
    const body = document.querySelector('#et-sheet-stage .et-sheet-body');
    if (!body.dataset.ready) {
        body.innerHTML = await fetch(new URL('./settings.html', import.meta.url)).then(r => r.text());
        body.querySelector('.et-title').outerHTML = menuHeading('Сцена и оформление');
        settingsNavigation(body);
        body.dataset.ready = '1';
        bindSettings($(body));
    }
    refreshSettings($(body));
    if (shellOn) {
        openSheet('stage');
        if (section) {
            const group = body.querySelector(section);
            if (!group) return;
            group.dataset.open = 'yes';
            const search = body.querySelector('.et-settings-search');
            search.value = '';
            search.dispatchEvent(new Event('input'));
            body.scrollTop += group.getBoundingClientRect().top - body.getBoundingClientRect().top - 12;
        }
    }
    else {
        // Desktop: the same panel lives in the extensions drawer.
        openDrawer('#extensions-settings-button');
    }
}

function bindSettings($root) {
    mountSamples($root[0].querySelector('.et-word-samples'), S);
    $root.on('input change', '[data-et-key]', function () {
        const key = this.dataset.etKey;
        let v;
        if (this.type === 'checkbox') v = this.checked;
        else if (this.type === 'number' || this.type === 'range') v = Number(this.value);
        else v = this.value;
        setPath(S(), key, v);
        save();
        onSettingChanged(key);
        if (this.type === 'range') $root.find(`[data-et-out="${key}"]`).text(v);
    });
    $root.on('click', '[data-et-do]', async function () {
        const what = this.dataset.etDo;
        if (what === 'models') return fillModels($root, true);
        if (what === 'helper-models') return fillHelperModels($root, true);
        if (what === 'dna') {
            this.disabled = true;
            try {
                const dna = await visualDna(S(), { force: true });
                $root.find('#et_dna').val(dna);
                $root.find('#et_dna_tag').val(S().dnaTag?.[currentCharacter()?.key] || '');
                toast().success('Внешность обновлена');
            } catch (e) {
                toast().error(e.message === 'no-helper' ? 'Нужна служебная модель' : e.message);
            } finally { this.disabled = false; }
        }
        if (what === 'test') { closeSheets(); generateFor(lastCharMessageId(), pickMode()); }
        if (what === 'look') {
            this.disabled = true;
            try {
                const look = await personaLook(S(), { force: true });
                $root.find('#et_user_look').val(look);
                toast().success(look ? 'Внешность игрока обновлена' : 'У персоны нет описания');
            } catch (e) {
                toast().error(e.message === 'no-helper' ? 'Нужна служебная модель' : e.message);
            } finally { this.disabled = false; }
        }
    });
    $root.on('change', '#et_dna_tag', function () {
        const ch = currentCharacter();
        if (!ch || ch.group) return;
        S().dnaTag ??= {};
        S().dnaTag[ch.key] = this.value.trim().toLowerCase().replace(/_/g, ' ');
        ctx().saveSettingsDebounced();
    });
    $root.on('change', '#et_user_look', function () {
        const id = personaKey();
        if (!id) return;
        S().personaLook ??= {};
        S().personaLook[id] = this.value.trim().toLowerCase().replace(/_/g, ' ');
        save();
    });
    $root.on('change', '#et_dna', function () {
        const ch = currentCharacter();
        if (!ch || ch.group) return;
        S().dna[ch.key] = this.value.trim();
        save();
    });
}

function refreshSettings($root) {
    const s = S();
    $root.find('[data-et-key]').each(function () {
        const v = getPath(s, this.dataset.etKey);
        if (this.type === 'checkbox') this.checked = Boolean(v);
        else this.value = v ?? '';
        if (this.type === 'range') $root.find(`[data-et-out="${this.dataset.etKey}"]`).text(v);
    });
    const $p = $root.find('#et_helper_profile').empty();
    $p.append(`<option value="">${ctx().extensionSettings?.elephant_memory?.helperProfile ? 'Как у Elephant Memory' : '— не выбран —'}</option>`);
    for (const p of listProfiles()) $p.append($('<option>').val(p.id).text(p.name));
    $p.val(s.helperProfile || '');
    $root.find('#et_profile_warn').toggle(!hasHelper(s));
    fillHelperModels($root, false);

    const ch = currentCharacter();
    $root.find('#et_dna_block').toggle(Boolean(ch && !ch.group));
    $root.find('#et_dna_name').text(ch?.name || '');
    $root.find('#et_dna').val(ch && !ch.group ? (s.dna[ch.key] || '') : '');
    $root.find('#et_dna_tag').val(ch && !ch.group ? (s.dnaTag?.[ch.key] || '') : '');
    $root.find('#et_user_look_name').text(ctx().name1 || '');
    $root.find('#et_user_look').val(s.personaLook?.[personaKey()] || '');
    fillModels($root, false);
    document.dispatchEvent(new CustomEvent('et-settings-refresh'));
}

async function fillModels($root, force) {
    const $m = $root.find('#et_image_model');
    if ($m.data('loaded') && !force) return;
    const current = S().images.model;
    $m.empty().append(`<option value="">${current ? current : '— загрузка… —'}</option>`);
    try {
        const models = await loadModels();
        $m.empty().append('<option value="">— выберите модель —</option>');
        for (const x of models) $m.append($('<option>').val(x.value).text(x.text));
        if (current && !models.some(x => x.value === current)) $m.append($('<option>').val(current).text(current));
        $m.val(current);
        $m.data('loaded', true);
    } catch (e) {
        $m.empty().append($('<option>').val(current || '').text(current || '—'));
        $root.find('#et_models_err').text(e.message).show();
    }
}

async function fillHelperModels($root, force) {
    const $m = $root.find('#et_helper_model');
    if (!$m.length || ($m.data('loaded') && !force)) return;
    const current = S().helperModel;
    try {
        const list = await loadHelperModels();
        const fmt = (v) => (v === null || v === undefined ? '?' : v < 1 ? v.toFixed(2) : v.toFixed(1));
        // grouped by provider (the part of the id before "/"), alphabetical inside; the recommended helper first
        const RECOMMENDED = ['deepseek/deepseek-v4.1-flash-1017'];
        const label = (x) => `${x.name}  ·  $${fmt(x.input)} / $${fmt(x.output)}`;
        const byName = (a, b) => String(a.name).localeCompare(String(b.name), 'en', { numeric: true, sensitivity: 'base' });
        const provider = (x) => (String(x.id).includes('/') ? String(x.id).split('/')[0] : 'other');
        $m.empty().append('<option value="">— не выбрана (профиль ниже) —</option>');
        const rec = list.filter(x => RECOMMENDED.includes(x.id));
        if (rec.length) { const $g = $('<optgroup label="★ Рекомендуемая">'); for (const x of rec) $g.append($('<option>').val(x.id).text(label(x))); $m.append($g); }
        const groups = {};
        for (const x of list) (groups[provider(x)] ??= []).push(x);
        for (const p of Object.keys(groups).sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }))) {
            const $g = $('<optgroup>').attr('label', p);
            for (const x of groups[p].sort(byName)) $g.append($('<option>').val(x.id).text(label(x)));
            $m.append($g);
        }
        if (current && !list.some(x => x.id === current)) $m.append($('<option>').val(current).text(current));
        $m.val(current || '');
        $m.data('loaded', true);
    } catch {
        $m.empty().append($('<option>').val(current || '').text(current || '— список недоступен —'));
    }
}

function onSettingChanged(key) {
    const s = S();
    if (key === 'readingMode' && shellOn) {
        reading?.dispose();
        reading = s.readingMode ? installReadingMode() : null;
    }
    if (['effects','separateVoices','storyArt','wordDepth'].includes(key)) stopDepth();
    if (['effects','separateVoices','storyArt','sceneObjects'].includes(key)) {
        globalThis.ElephantCore?.voices?.updatePrompt?.();
        globalThis.ElephantCore?.voices?.refresh?.();
    }
    if (key === 'effects' || key === 'intensity') {
        if (!s.effects || !s.intensity) clearImpact();
        applyScene(scene, { events: false });
    }
    if (['sound', 'soundVol', 'soundAmbient'].includes(key)) { SND.configure({ on: s.sound, vol: s.soundVol, amb: s.soundAmbient }); if (key === 'soundVol' || key === 'sound') { SND.unlock(); SND.play('hit'); } }
    if (key === 'shell') toast().info('Перезагрузите страницу, чтобы применить');
    if (key === 'keepAwake') globalThis.ElephantApp?.keepScreenOn(s.keepAwake);
    if (key === 'backdrop' || key === 'backdropDim') setBackdrop(currentImage(chatData(), ctx().chat));
    if (key === 'helperProfile' || key === 'helperModel') $('#et_profile_warn').toggle(!hasHelper(s));
}

// ------------------------------------------------------------------ chat lifecycle

function clearImpact() {
    document.body.classList.remove('et-pulse');
    document.getElementById('sheld')?.classList.remove('et-shake', 'et-shake-hard');
    document.querySelector('#et-backdrop .et-bd-flash')?.classList.remove('et-go');
    document.getElementById('et-slash')?.classList.remove('et-go');
}

function restoreScene(chatChanged = false) {
    streamCursor = lastStreamCheck = 0;
    clearImpact();
    effects.clear();
    const c = ctx();
    const data = chatData();
    const chat = c.chat || [];
    const id = lastCharMessageId();
    const initial = recalledScene(data, chat, id, c.chatMetadata?.elephant_game);
    applyScene(initial, { events: false, restoring: true });
    setBackdrop(currentImage(data, chat), chatChanged);
}

function onChatChanged() {
    reading?.wake();
    imageBusy?.abort();
    imageBusy = null;
    sceneSeq++;
    playedEvents.clear();
    // Picking a character in SillyTavern's own list leaves its panel open over the chat.
    const $nav = $('#rightNavHolder .drawer-content.openDrawer');
    if ($nav.length && shellOn) $('#rightNavHolder .drawer-toggle').first().trigger('click');
    document.body.classList.toggle('et-group-chat', Boolean(ctx().groupId));
    document.body.classList.remove('et-generating');
    restoreScene(true);
    // Pre-compute the character's visual reference while the user reads.
    const s = S();
    if (s.images.enabled && s.images.auto !== 'off' && hasHelper(s)) visualDna(s).catch(() => {});
}

function addMessageButtons() {
    const $tpl = $('#message_template .extraMesButtons');
    if ($tpl.length && !$tpl.find('.et-gen-pov').length) {
        $tpl.prepend('<div title="POV-кадр (Elephant Stage)" class="mes_button et-gen-pov fa-solid fa-eye"></div>' +
            '<div title="Портрет персонажа (Elephant Stage)" class="mes_button et-gen-portrait fa-solid fa-image-portrait"></div>');
    }
    $(document).on('click', '.et-gen-pov, .et-gen-portrait', function () {
        const id = Number($(this).closest('.mes').attr('mesid'));
        if (Number.isInteger(id)) generateFor(id, this.classList.contains('et-gen-pov') ? 'pov' : 'portrait');
    });
}

function registerCommands() {
    const c = ctx();
    if (!c.SlashCommandParser || !c.SlashCommand) return;
    const add = (name, help, fn, args = []) => c.SlashCommandParser.addCommandObject(c.SlashCommand.fromProps({
        name, helpString: help, callback: fn, unnamedArgumentList: args,
    }));
    add('stage-pov', 'Elephant Stage: POV-кадр последней сцены.', async () => { await generateFor(lastCharMessageId(), 'pov'); return ''; });
    add('stage-portrait', 'Elephant Stage: портрет персонажа.', async () => { await generateFor(lastCharMessageId(), 'portrait'); return ''; });
    add('stage-mood', `Elephant Stage: закрепить настроение (${MOOD_IDS.join(', ')}) или "auto".`, async (_a, value) => {
        const v = String(value || '').trim();
        S().lockMood = Object.hasOwn(MOODS, v) ? v : '';
        save();
        applyScene(scene, { events: false });
        return S().lockMood || 'auto';
    });
    add('stage-fx', `Elephant Stage: показать эффект (${['hit', 'blood', 'explosion', 'lightning', 'kiss', 'magic', 'heartbeat'].join(', ')}).`, async (_a, value) => {
        playEvents([String(value || 'hit').trim()]);
        return '';
    });
}

// ------------------------------------------------------------------ init

export async function init() {
    S();
    const c = ctx();
    shellOn = shouldShell();
    document.documentElement.classList.add('et-stage-ready');
    document.body.classList.add('et-stage');
    if (shellOn) {
        document.body.classList.add('et-shell');
        buildShell();
        if (S().readingMode) reading = installReadingMode();
    } else {
        // Desktop: effects still run behind the chat, settings sit in the extensions drawer.
        const backdrop = $('<div id="et-backdrop" aria-hidden="true"><div class="et-bd-gradient"></div><img class="et-bd-img et-bd-a" alt=""><img class="et-bd-img et-bd-b" alt=""><div class="et-bd-vignette"></div><div class="et-bd-flash"></div></div>');
        $('body').prepend(backdrop);
        effects.mount(backdrop[0]);
        const html = await fetch(new URL('./settings.html', import.meta.url)).then(r => r.text());
        const $panel = $(`<div id="elephant_stage_settings" class="inline-drawer"><div class="inline-drawer-toggle inline-drawer-header"><b>🎭 Elephant Stage</b><div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div></div><div class="inline-drawer-content et-desktop-settings">${html}</div></div>`);
        $('#extensions_settings2').append($panel);
        if (inApp()) {
            const app = document.createElement('div');
            $panel.find('.et-settings').prepend(app);
            mountUpdates(app);
        }
        bindSettings($panel);
        refreshSettings($panel);
    }
    bindReplay(document.getElementById('chat'));
    effects.setEnabled(S().effects);
    SND.init();
    SND.configure({ on: S().sound, vol: S().soundVol, amb: S().soundAmbient });
    if (inApp() && S().keepAwake) globalThis.ElephantApp.keepScreenOn(true);

    addMessageButtons();
    registerCommands();

    const ev = c.eventSource;
    const et = c.eventTypes ?? c.event_types;
    for (const type of [et.CHAT_CHANGED, et.MESSAGE_SWIPED, et.MESSAGE_EDITED, et.MESSAGE_DELETED, et.GENERATION_STARTED]) {
        if (type) ev.on(type, stopDepth);
    }
    ev.on(et.CHAT_CHANGED, () => onChatChanged());
    ev.on(et.MESSAGE_RECEIVED, (id, type) => {
        if (type === 'impersonate' || type === 'extension') return;
        streamCursor = 0;
        const valid = sceneTarget(Number(id));
        setTimeout(() => { if (valid()) readScene(Number(id)); }, 50);
    });
    for (const e of [et.MESSAGE_SWIPED, et.MESSAGE_DELETED, et.MESSAGE_EDITED]) if (e) {
        ev.on(e, id => {
            playedEvents.delete(Number(id));
            if (e === et.MESSAGE_DELETED) playedEvents.clear();
            restoreScene();
        });
    }
    const settle = event => {
        const hidden = document.hidden || event.type === 'freeze';
        document.body.classList.toggle('et-stage-paused', hidden);
        if (!hidden && !effects.motion?.matches) return;
        clearImpact();
        paintEnvironment(document.getElementById('et-backdrop'), scene, effects.enabled, false);
    };
    for (const type of ['visibilitychange','freeze','resume']) document.addEventListener(type, settle);
    effects.onMotionChange(settle);
    ev.on(et.GENERATION_STARTED, () => { streamCursor = lastStreamCheck = 0; document.body.classList.add('et-generating'); });
    for (const e of [et.GENERATION_ENDED, et.GENERATION_STOPPED]) if (e) ev.on(e, () => document.body.classList.remove('et-generating'));
    if (et.STREAM_TOKEN_RECEIVED) ev.on(et.STREAM_TOKEN_RECEIVED, onStreamToken);
    for (const e of [et.CHARACTER_PAGE_LOADED, et.CHARACTER_EDITED, et.SETTINGS_UPDATED]) if (e) ev.on(e, () => updateHeader());

    globalThis.ElephantStage = { handleBack, openSheet, closeSheets, applyScene, externalScene, playEvents, generateFor, sound: SND, effects, shake, flash, getScene: () => scene, presets: AMBIENT_PRESETS, sizes: SIZES };
    window.addEventListener('et-insets', () => effects.resize());
    onChatChanged();
    log('loaded', shellOn ? '(mobile shell)' : '(desktop)');
}
