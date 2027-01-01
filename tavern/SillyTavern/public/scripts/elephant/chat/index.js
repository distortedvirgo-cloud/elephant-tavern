import { heldText, observable, pinQuote } from './direct.js';
import { bindSpeakers, canInspect, discussion, inspectQuote, offerMaterials } from './direct-ui.js';
import { watchMessages, replyCache } from './background.js';
import { ideaWindow, ideaVariables, parseIdeas, ideaLine } from './ideas.js';
import { visibleText } from '../stage/visible.js';
import { render as renderPrompt, textOf } from '../game/prompts.js';
import { openPromptEditor } from '../ooc/index.js';
/*
 * Elephant Core — the mobile chat screen.
 *
 *  • gestures on messages: swipe left on the last reply → another variant,
 *    swipe right → back; long-press any message → action sheet;
 *  • the per-message button row is replaced by that sheet on phones;
 *  • reply ideas: three short options for {{user}} (bold / careful / unexpected)
 *    from the helper model, as chips over the input — tap sends, hold edits.
 */
import { branchChat, createNewBookmark } from '../../bookmarks.js';
import { ctx, callHelper, hasHelper, whenRevealed, haptic, log, toast } from '../stage/helper.js';
import { canOpenArtifact, openArtifact } from '../artifact/index.js';
import { getArtifactState } from '../artifact/store.js';
import { displayItem } from '../artifact/translation.js';

const $ = (...a) => globalThis.jQuery(...a);
const MODULE = 'elephant_chat';
const DEFAULTS = { gestures: true, ideas: 'button' }; // ideas: off | button | auto

function S() {
    const es = ctx().extensionSettings;
    es[MODULE] ??= structuredClone(DEFAULTS);
    for (const [k, v] of Object.entries(DEFAULTS)) if (es[MODULE][k] === undefined) es[MODULE][k] = v;
    return es[MODULE];
}
const stageSettings = () => ctx().extensionSettings?.elephant_stage ?? {};
const shell = () => document.body.classList.contains('et-shell');

// ------------------------------------------------------------------ gestures

function lastMesId() { return (ctx().chat?.length ?? 0) - 1; }

function bindGestures() {
    const chatEl = document.getElementById('chat');
    if (!chatEl) return;
    bindSpeakers(chatEl);
    let start = null;
    let held = false;
    let pressTimer = null;
    let moved = false;

    const clear = () => { clearTimeout(pressTimer); pressTimer = null; };

    chatEl.addEventListener('contextmenu', e => {
        if (!S().gestures || !e.target.closest('.mes_text') || e.target.closest('button, a, input, textarea')) return;
        if (start || document.body.classList.contains('ec-sheet-open')) { e.preventDefault(); return; }
        if (document.getSelection()?.isCollapsed !== false) return;
        const mes = e.target.closest('.mes');
        const quote = heldText(e.target,e.clientX,e.clientY);
        if (!mes || !quote || !globalThis.ElephantGame?.isActive?.()) return;
        e.preventDefault();
        openActions(Number(mes.getAttribute('mesid')),quote);
    });
    chatEl.addEventListener('touchstart', (e) => {
        clear();
        held = false;
        if (start) start.mes.style.transform = '';
        start = null;
        if (!S().gestures || e.touches.length !== 1) return;
        const mes = e.target.closest('.mes');
        if (!mes || e.target.closest('textarea, input, button, a, .et-speaker, .mes_buttons, .swipe_left, .swipe_right, .mes_edit_buttons, .mes_media_container')) return;
        if (mes.querySelector('.edit_textarea')) return;
        start = { x: e.touches[0].clientX, y: e.touches[0].clientY, mes, t: Date.now() };
        moved = false;
        pressTimer = setTimeout(() => {
            if (!moved && start) {
                if (!mes.isConnected) { start = null; return; }
                const quote = heldText(e.target,start.x,start.y);
                haptic('tick');
                start.mes.style.transform = '';
                start = null;
                held = true;
                openActions(Number(mes.getAttribute('mesid')),quote);
            }
        }, 480);
    }, { passive: true });

    chatEl.addEventListener('touchmove', (e) => {
        if (!start) return;
        const dx = e.touches[0].clientX - start.x;
        const dy = e.touches[0].clientY - start.y;
        if (Math.abs(dx) > 10 || Math.abs(dy) > 10) { moved = true; clear(); }
        const id = Number(start.mes.getAttribute('mesid'));
        if (id === lastMesId() && !ctx().chat[id]?.is_user && Math.abs(dx) > Math.abs(dy) * 1.4) {
            start.mes.style.transform = `translateX(${Math.max(-60, Math.min(60, dx * 0.35))}px)`;
        }
    }, { passive: true });

    chatEl.addEventListener('touchend', (e) => {
        clear();
        // The sheet now covers the original press. Suppress its compatibility
        // click so lifting the finger cannot pick an action or dismiss the sheet.
        if (held) { held = false; if (e.cancelable) e.preventDefault(); return; }
        if (!start) return;
        const mes = start.mes;
        mes.style.transform = '';
        const dx = e.changedTouches[0].clientX - start.x;
        const dy = e.changedTouches[0].clientY - start.y;
        const id = Number(mes.getAttribute('mesid'));
        const fast = Date.now() - start.t < 700;
        start = null;
        if (!fast || Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(dy) * 1.6) return;
        if (id !== lastMesId() || ctx().chat[id]?.is_user) return;
        haptic('tick');
        $(mes).find(dx < 0 ? '.swipe_right' : '.swipe_left').first().trigger('click');
    }, { passive:false });
    chatEl.addEventListener('touchcancel', () => { clear(); held = false; if (start) start.mes.style.transform = ''; start = null; });
}

// ------------------------------------------------------------------ action sheet

function ensureSheet() {
    if (document.getElementById('ec-actions')) return;
    $('body').append('<div id="ec-scrim"></div><section id="ec-actions" class="ec-sheet"><div class="ec-grip"></div><div class="ec-preview"></div><div class="ec-list"></div></section>');
    $('#ec-scrim').on('click', closeActions);
}

function closeActions() {
    const open = $('#ec-actions').hasClass('ec-open');
    $('#ec-actions').removeClass('ec-open');
    $('body').removeClass('ec-sheet-open');
    return open;
}

function openActions(id, fragment = '') {
    const c = ctx();
    const msg = c.chat?.[id];
    if (!msg) return;
    ensureSheet();
    const isLast = id === lastMesId();
    const isChar = !msg.is_user && !msg.is_system;
    const $mes = $(`#chat .mes[mesid="${id}"]`);
    const game = globalThis.ElephantGame;
    const translated = msg.extra?.display_text;
    const quote = fragment && game?.isActive?.() && observable(game.currentState(),msg,fragment);
    const initial = msg.mes;
    const swipe = msg.swipe_id;
    const chatId = c.getCurrentChatId?.();
    const last = lastMesId();
    const current = () => ctx().getCurrentChatId?.() === chatId && ctx().chat?.[id] === msg &&
        msg.mes === initial && msg.swipe_id === swipe && lastMesId() === last;
    const primary = [
        quote && ['quote','fa-quote-left','В черновик'],
        quote && ['detail','fa-link','Разобрать'],
        ['copy', 'fa-copy', 'Копировать'],
        ['edit', 'fa-pen', 'Изменить'],
        isChar && isLast && ['continue', 'fa-forward', 'Продолжить'],
        isChar && isLast && ['swipe', 'fa-shuffle', 'Другой ответ'],
        $mes.find('.em_tr_toggle').length && ['translate', 'fa-globe', 'Перевод ⇄ оригинал'],
    ];
    const images = isChar && globalThis.ElephantStage ? [
        ['frame', 'fa-clapperboard', 'Кадр сцены'],
        ['pov', 'fa-eye', 'От первого лица'],
        ['scene', 'fa-panorama', 'Общий план'],
    ] : [];
    const manage = [
        ['branch', 'fa-code-branch', 'Ветка отсюда'],
        ['checkpoint', 'fa-flag', 'Сохранить точку'],
        ['delete', 'fa-trash-can', isLast ? 'Удалить' : 'Удалить отсюда и ниже', 'ec-danger'],
    ];
    const text = visibleText(translated || msg.mes);
    const preview = quote || text;
    const sheet = $('#ec-actions');
    sheet.find('.ec-preview').html(`<b>${escapeHtml(msg.name)}</b><span>${escapeHtml(preview.slice(0, 160))}${preview.length > 160 ? '…' : ''}</span><button type="button" aria-label="Закрыть">×</button>`);
    sheet.find('.ec-preview button').on('click', closeActions);
    const buttons = rows => '<div class="ec-buttons">' + rows.filter(Boolean).map(([act, icon, label, cls]) =>
        `<button type="button" class="ec-item ${cls || ''}" data-act="${act}"><i class="fa-solid ${icon}" aria-hidden="true"></i><span>${label}</span></button>`).join('') + '</div>';
    const group = (title, rows) => rows.length ? `<details><summary>${title}</summary>${buttons(rows)}</details>` : '';
    sheet.find('.ec-list').html(buttons(primary) + group('Иллюстрация', images) + group('Ветки и удаление', manage))
        .off('click').on('click', '.ec-item', async function () {
            closeActions();
            if (!current()) return;
            const action = this.dataset.act;
            if (action !== 'quote' && action !== 'detail') return runAction(action, id, $mes, text, current);
            if (!game.isActive() || msg.extra?.display_text !== translated || !observable(game.currentState(),msg,quote)) return;
            if (action === 'detail') return inspectQuote(msg,quote);
            const field = document.getElementById('send_textarea');
            if (!field || field.disabled) return;
            field.value += (field.value.trim() ? '\n' : '') + '«' + quote + '» — ';
            field.dispatchEvent(new Event('input',{bubbles:true}));
            field.focus();
            field.setSelectionRange(field.value.length,field.value.length);
        });
    sheet.find('details').on('toggle', function () {
        if (!this.open) return;
        sheet.find('details').not(this).prop('open', false);
        const overflow = this.getBoundingClientRect().bottom - sheet[0].getBoundingClientRect().bottom;
        if (overflow > 0) sheet[0].scrollTop += overflow + 12;
    });
    sheet.addClass('ec-open').scrollTop(0);
    $('body').addClass('ec-sheet-open');
}

async function runAction(act, id, $mes, text, current) {
    const c = ctx();
    switch (act) {
        case 'copy':
            try { await navigator.clipboard.writeText(text); toast().success('Скопировано'); } catch { toast().warning('Не удалось скопировать'); }
            break;
        case 'edit': $mes.find('.mes_edit').first().trigger('click'); break;
        case 'continue': await c.executeSlashCommandsWithOptions('/continue'); break;
        case 'swipe': $mes.find('.swipe_right').first().trigger('click'); break;
        case 'frame': globalThis.ElephantStage?.generateFor(id, 'auto'); break;
        case 'scene': globalThis.ElephantStage?.generateFor(id, 'scene'); break;
        case 'pov': globalThis.ElephantStage?.generateFor(id, 'pov'); break;
        case 'portrait': globalThis.ElephantStage?.generateFor(id, 'portrait'); break;
        case 'translate': $mes.find('.em_tr_toggle').first().trigger('click'); break;
        case 'branch': await branchChat(id); break;
        case 'checkpoint': await createNewBookmark(id); break;
        case 'delete': {
            const last = lastMesId();
            const many = id < last;
            const ok = await c.Popup.show.confirm(many ? `Удалить ${last - id + 1} сообщ.?` : 'Удалить сообщение?', many ? 'Это сообщение и все после него.' : '');
            if (ok && current()) await c.executeSlashCommandsWithOptions(`/cut ${id}-${last}`);
            break;
        }
        default:
    }
}

function escapeHtml(s) {
    return String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

// ------------------------------------------------------------------ reply ideas

let ideasVersion = 0;
let ideasTimer;

function ensureIdeasBar() {
    if (document.getElementById('ec-ideas')) return;
    $('#form_sheld').prepend('<div id="ec-ideas"></div>');
    $('#form_sheld').prepend('<div id="ec-quick" role="group" aria-label="Действия в чате" hidden></div>');
    $('#leftSendForm').append('<button type="button" id="ec-quick-btn" aria-label="Действия в чате" aria-expanded="false" aria-controls="ec-quick"><i class="fa-solid fa-bars" aria-hidden="true"></i></button>');
    const trigger = document.getElementById('ec-quick-btn');
    if (trigger) {
        const label = () => trigger.setAttribute('aria-label', ['Действия в чате',
            trigger.hasAttribute('data-ea-ready') && 'Новый предмет',
            trigger.hasAttribute('data-ooc-ready') && 'Готовы правки OOC'].filter(Boolean).join('. '));
        new MutationObserver(label).observe(trigger,{ attributes:true, attributeFilter:['data-ea-ready','data-ooc-ready'] });
        label();
    }
    $('#ec-quick-btn').on('click', () => {
        if (closeQuick()) return;
        showQuick(false);
    });
    function showQuick(more) {
        const panel = document.getElementById('ec-quick');
        panel.replaceChildren();
        const actions = quickActions();
        const top = ['scene','abilities','artifact','map'];
        if (actions.some(([id]) => id === 'review')) top.unshift('review');
        const game = actions.some(([id]) => id === 'abilities');
        const grouped = game && actions.some(([id]) => !top.includes(id) && id !== 'hero');
        if (top.filter(key => actions.some(([id]) => id === key)).length < 3) top.push('hero');
        const primary = top.map(key => actions.find(([id]) => id === key)).filter(Boolean);
        const shown = !grouped ? actions : more ? actions.filter(([id]) => !top.includes(id)) : primary;
        const entries = shown.map(([id,label,icon]) => [label,icon,() => {
            closeQuick(true);
            // A proposal can arrive while the menu is already open.
            const key = name => ({ itemSetup:'artifact', review:'ooc' }[name] || name);
            quickActions().find(([name]) => key(name) === key(id))?.[3]();
        }]);
        if (grouped) {
            const toggle = [more ? 'Назад' : 'Ещё', more ? 'fa-chevron-left' : 'fa-ellipsis', () => showQuick(!more)];
            if (more) entries.unshift(toggle);
            else entries.push(toggle);
        }
        for (const [label,icon,fn] of entries) {
            const button = document.createElement('button');
            button.type = 'button';
            const glyph = document.createElement('i');
            glyph.classList.add('fa-solid', icon);
            glyph.setAttribute('aria-hidden', 'true');
            button.append(glyph, label);
            button.onclick = fn;
            panel.append(button);
        }
        panel.hidden = false;
        panel.scrollTop = 0;
        $('#ec-quick-btn').attr('aria-expanded', 'true');
        panel.firstElementChild?.focus({ preventScroll: true });
    }
    document.addEventListener('pointerdown', event => {
        if (!event.target.closest('#ec-quick, #ec-quick-btn')) closeQuick();
    });
    document.addEventListener('keydown', event => {
        if (event.key === 'Escape' && closeQuick(true)) event.preventDefault();
    });
}

function closeQuick(focus = false) {
    const panel = document.getElementById('ec-quick');
    if (!panel || panel.hidden) return false;
    panel.hidden = true;
    $('#ec-quick-btn').attr('aria-expanded', 'false');
    if (focus) document.getElementById('ec-quick-btn').focus({ preventScroll: true });
    return true;
}

function quickActions() {
    const game = globalThis.ElephantGame;
    const state = game?.isActive() ? game.currentState() : null;
    const actions = [];
    if (state && !state.enc && game.playMenu && ctx().chat?.length) {
        const label = 'В сцене';
        actions.push(['scene', label, 'fa-compass', () => game.playMenu()]);
    }
    if (state) actions.push(['abilities', 'Умения', 'fa-wand-magic-sparkles', () => game.openAbilities()]);
    if (state && game.canOpenMap(state)) actions.push(['map', 'Карта', 'fa-map', () => game.openStateSheet('map')]);
    if (state?.items?.length) actions.push(['items', 'Инвентарь', 'fa-box-open', () => game.openStateSheet('items')]);
    if (canOpenArtifact()) {
        const artifact = getArtifactState();
        const item = artifact.active || artifact.proposal;
        actions.push([item ? 'artifact' : 'itemSetup', displayItem(item)?.title || 'Сюжетный предмет', 'fa-gem', openArtifact]);
    }
    if (state?.goals?.some(g => g.status === 'active') || state?.offers?.some(o => o.status === 'offered')) {
        actions.push(['goals', 'Цели', 'fa-bullseye', () => game.openStateSheet('goals')]);
    }
    if (S().ideas !== 'off' && ctx().chat?.length && !ctx().chat.at(-1).is_user) {
        if ($('#ec-ideas').children().length) actions.push(['hideIdeas', 'Скрыть варианты ответа', 'fa-eye-slash', clearIdeas]);
        else if (!state || state.enc || !game.playMenu) actions.push(['showIdeas', 'Варианты ответа', 'fa-lightbulb', () => loadIdeas(true)]);
    }
    if (state) actions.push(['hero', 'Герой', 'fa-user', () => game.openStateSheet('hero')]);
    else actions.push(['characters', 'Персонажи', 'fa-address-book', () => {
        if (shell()) globalThis.ElephantStage.openSheet('chars');
        else {
            const drawer = $('#rightNavHolder');
            if (!drawer.find('.drawer-content').hasClass('openDrawer')) drawer.find('.drawer-toggle').first().trigger('click');
            $('#rm_button_characters').trigger('click');
        }
    }]);
    if (ctx().chat?.length) {
        const ready = document.getElementById('ec-quick-btn')?.hasAttribute('data-ooc-ready');
        actions.push([ready ? 'review' : 'ooc', ready ? 'Правки OOC' : 'Инструкции OOC', 'fa-pen', () => openPromptEditor()]);
    }
    return actions;
}

function clearIdeas() {
    ideasVersion++;
    clearTimeout(ideasTimer);
    $('#ec-ideas').empty().removeClass('ec-show');
}

async function requestIdeas(source,current) {
    const ss = stageSettings();
    const api = globalThis.ElephantGame;
    const gameState = api?.isActive?.() ? api.currentState() : null;
    const vars = ideaVariables(source, gameState, gameState ? api.engine.energyOf(gameState) : undefined);
    if (!vars) return [];
    const prompt = renderPrompt('player_ideas', vars);
    const out = await callHelper(ss, 'You write short, vivid player options for interactive fiction. Output only JSON.', prompt, 480,
        { json:true, requireComplete:true, task:'Варианты ответа' });
    if (!current()) return [];
    return parseIdeas(out, gameState || source.snapshot);
}

const cachedIdeas = replyCache();
function ideaRequest(last) {
    const anchored = watchMessages(ctx, [last], {atEnd:true});
    const enabled = () => anchored() && S().ideas !== 'off' && hasHelper(stageSettings());
    return async (wanted = () => true) => {
        if (!enabled()) return null;
        const api = globalThis.ElephantGame;
        // Translation and the tracker can finish in either order. These are
        // existing jobs, never a polling loop or another model request.
        await Promise.all([whenRevealed(), api?.pendingReport?.(last)]);
        if (!enabled() || !wanted()) return null;
        const source = ideaWindow(ctx());
        if (!source) return null;
        const active = api?.isActive?.();
        const prompt = textOf('player_ideas');
        const current = () => enabled() && source.current(ctx()) && api?.isActive?.() === active && textOf('player_ideas') === prompt;
        const options = await cachedIdeas(last,current,() => requestIdeas(source,current));
        return current() ? { options, current } : null;
    };
}

function sceneIdeas() {
    const c = ctx(), last = c.chat?.at(-1);
    if (!last || last.is_user || last.is_system || S().ideas === 'off' || !hasHelper(stageSettings())) return null;
    const load = ideaRequest(last);
    return async () => {
        try {
            const result = await load();
            return result?.options.map(o => ideaLine(o,last,true)) || [];
        } catch (e) { log('ideas failed', e?.name); return []; }
    };
}

async function loadIdeas(force = false) {
    if (S().ideas === 'off') return;
    const c = ctx();
    const id = lastMesId();
    const last = c.chat?.[id];
    if (!last || last.is_user || last.is_system) return;
    if (!force && ($('#ec-ideas').children().length || $('#send_textarea').val()?.trim())) return;
    const ss = stageSettings();
    if (!hasHelper(ss)) { if (force) toast().info('Выберите служебную модель в «Сцена и оформление»'); return; }
    clearIdeas();
    const version = ideasVersion;
    const load = ideaRequest(last);
    const wanted = () => version === ideasVersion && (force || (!$('#send_textarea').val()?.trim() && $('#ec-quick').prop('hidden')));
    ensureIdeasBar();
    if (force) $('#ec-ideas').addClass('ec-show').html('<div class="ec-idea ec-loading">Подбираю реплики…</div>');
    try {
        const result = await load(() => wanted() && (force || globalThis.ElephantGame?.suggestAutomatically?.() !== false));
        if (!wanted()) return;
        if (!result || (!result.options.length && !force)) { clearIdeas(); return; }
        if (!result.options.length) {
            $('#ec-ideas').html('<div class="ec-idea ec-loading">Для этой реплики нет готовых вариантов</div>');
            ideasTimer = setTimeout(clearIdeas, 3000);
            return;
        }
        renderIdeas(result.options, () => version === ideasVersion && result.current());
    } catch (e) {
        if (!wanted()) return;
        log('ideas failed', e?.name);
        if (!force) return;
        $('#ec-ideas').html('<div class="ec-idea ec-loading">Варианты ответа пока недоступны</div>');
        ideasTimer = setTimeout(clearIdeas, 3000);
    }
}

const TONE = { bold: ['🔥', 'Смело'], careful: ['🛡', 'Осторожно'], unexpected: ['🎲', 'Неожиданно'] };

function renderIdeas(options, current) {
    const $bar = $('#ec-ideas').empty().addClass('ec-show');
    if (options.length) globalThis.ElephantGame?.markSuggestion?.('shown');
    for (const o of options) {
        const [icon, label] = Object.hasOwn(TONE,o.tone) ? TONE[o.tone] : ['✨', ''];
        const line = ideaLine(o,ctx().chat.at(-1),globalThis.ElephantGame?.isActive?.());
        const $b = $(`<button type="button" class="ec-idea" data-tone="${escapeHtml(o.tone)}"><small>${icon} ${label}</small><span>${escapeHtml(line)}</span></button>`);
        // A scroll through the bar must never pick an idea: only a still tap sends, a still hold edits.
        let held = false;
        let moved = false;
        let t = null;
        let x0 = 0;
        let y0 = 0;
        const pos = (e) => (e.touches?.[0] ?? e.changedTouches?.[0] ?? e);
        $b.on('touchstart mousedown', (e) => {
            const p = pos(e.originalEvent ?? e);
            x0 = p.clientX; y0 = p.clientY;
            held = false; moved = false;
            clearTimeout(t);
            t = setTimeout(() => { if (!moved && current() && $b[0].isConnected) { held = true; useIdea(o, false); haptic('tick'); } }, 550);
        })
            .on('touchmove mousemove', (e) => {
                const p = pos(e.originalEvent ?? e);
                if (Math.abs(p.clientX - x0) > 8 || Math.abs(p.clientY - y0) > 8) { moved = true; clearTimeout(t); }
            })
            .on('touchend mouseup mouseleave touchcancel', () => clearTimeout(t))
            .on('click', (e) => {
                e.preventDefault();
                if (held || moved || !$b[0].isConnected) return;
                if (!current()) { clearIdeas(); return; }
                useIdea(o, !globalThis.ElephantGame?.isActive?.());
            });
        $bar.append($b);
    }
}

function useIdea(o, send) {
    const $ta = $('#send_textarea');
    if (!$ta.length || $ta.prop('disabled')) return;
    const draft = $ta.val() || '';
    if (draft.trim()) send = false;
    const line = ideaLine(o,ctx().chat.at(-1),globalThis.ElephantGame?.isActive?.(),send);
    $ta.val((draft.trim() ? draft + '\n' : '') + line).trigger('input');
    globalThis.ElephantGame?.markSuggestion?.('picked');
    clearIdeas();
    if (send) $('#send_but').trigger('click');
    else $ta.trigger('focus');
}

// ------------------------------------------------------------------ settings & init

function settingsHtml() {
    const s = S();
    return `<div class="et-group" id="ec_settings">
        <h4 class="et-h">💬 Чат</h4>
        <label class="et-check"><input type="checkbox" id="ec_gestures" ${s.gestures ? 'checked' : ''}><span>Жесты: свайп последнего ответа — другой вариант, удержание фразы — меню и действия с текстом</span></label>
        <label class="et-field">Варианты ответа
            <select id="ec_ideas" class="text_pole">
                <option value="off" ${s.ideas === 'off' ? 'selected' : ''}>Выключены</option>
                <option value="button" ${s.ideas === 'button' ? 'selected' : ''}>По запросу</option>
                <option value="auto" ${s.ideas === 'auto' ? 'selected' : ''}>После каждого ответа</option>
            </select>
        </label>
    </div>`;
}

export async function init() {
    S();
    const c = ctx();
    const ev = c.eventSource;
    const et = c.eventTypes ?? c.event_types;
    bindGestures();
    ensureSheet();
    ensureIdeasBar();
    document.body.classList.toggle('ec-gesture-ui', shell() && S().gestures);

    $('#send_textarea').on('input.ecIdeas', function () {
        if (this.value.trim() && $('#ec-ideas').hasClass('ec-show')) clearIdeas();
    });
    ev.on(et.MESSAGE_RECEIVED, (id, type) => {
        clearIdeas();
        if (S().ideas !== 'auto' || ['impersonate','extension'].includes(type) || Number(id) !== lastMesId()) return;
        const anchored = watchMessages(ctx, [ctx().chat[Number(id)]], {atEnd:true});
        ideasTimer = setTimeout(() => { if (anchored()) loadIdeas(false); }, 400);
    });
    const resetChatActions = () => { closeActions(); closeQuick(); clearIdeas(); };
    for (const e of [et.MESSAGE_SENT, et.CHAT_CHANGED, et.MESSAGE_SWIPED, et.MESSAGE_DELETED, et.MESSAGE_EDITED, et.MESSAGE_UPDATED]) if (e) ev.on(e, resetChatActions);
    if (et.GENERATION_STARTED) ev.on(et.GENERATION_STARTED, (type, _opts, dryRun) => {
        if (!dryRun && type !== 'quiet') resetChatActions();
    });
    $(document).on('click', '.em_tr_toggle', clearIdeas);

    if (et.CHAT_CHANGED) ev.on(et.CHAT_CHANGED, () => pinQuote(null));
    document.addEventListener('et-settings-refresh', () => {
        const $body = $('#et-sheet-stage .et-sheet-body .et-settings, #elephant_stage_settings .et-settings').first();
        if ($body.length && !$body.find('#ec_settings').length) $body.find('.et-group').first().after(settingsHtml());
    });
    $(document).on('change', '#ec_gestures', function () { S().gestures = this.checked; document.body.classList.toggle('ec-gesture-ui', shell() && this.checked); c.saveSettingsDebounced(); });
    $(document).on('change', '#ec_ideas', function () {
        S().ideas = this.value;
        c.saveSettingsDebounced();
        closeQuick();
        clearIdeas();
    });

    // Android back: our sheet first.
    const st = globalThis.ElephantStage;
    if (st && !st.__ecBack) {
        const original = st.handleBack;
        st.handleBack = () => closeQuick(true) || closeActions() || original();
        st.__ecBack = true;
    }
    globalThis.ElephantChat = { openActions, canInspect, discussion, inspectQuote, offerMaterials, loadIdeas, sceneIdeas, suggestionsEnabled: () => S().ideas !== 'off' };
}
