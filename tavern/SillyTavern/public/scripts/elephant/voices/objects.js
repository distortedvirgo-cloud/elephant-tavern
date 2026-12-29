import { hashText } from '../memory/translate.js';
import { visibleText } from '../stage/visible.js';
import { ctx } from '../stage/helper.js';

const kinds = new Map(Object.entries({ message:'✉  Сообщение', letter:'✎  Письмо', notice:'◆  Объявление', seal:'✧  Печать', terminal:'⌁  Терминал', puzzle:'◇  Загадка' }));
const label = (value, limit) => typeof value === 'string' && value.length <= limit
    && /^[\p{L}\p{M}\d][\p{L}\p{M}\d ’'«»,.?!:—–-]*$/u.test(value.trim()) ? value.trim() : '';

export function objectIndex(text, phrase) {
    if (!phrase) return -1;
    const pattern = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const hit = new RegExp('(^|[^\\p{L}\\p{M}\\d])(' + pattern + ')(?![\\p{L}\\p{M}\\d])', 'iu').exec(text);
    return hit ? hit.index + hit[1].length : -1;
}

export function sceneObjects(raw, source) {
    if (!Array.isArray(raw)) return [];
    const text = visibleText(source);
    const found = new Map();
    for (const item of raw.slice(0, 8)) {
        const quote = label(item?.quote, 60);
        const name = label(item?.name, 48);
        if (!name || objectIndex(text, quote) < 0) continue;
        const actions = Array.isArray(item.actions) ? item.actions.slice(0, 4).map(a => label(a, 96)).filter(Boolean) : [];
        const kind = kinds.has(item.kind) ? item.kind : '';
        const excerpt = kind && typeof item.excerpt === 'string' && item.excerpt.length >= 10 && item.excerpt.length <= 180
            && text.includes(item.excerpt) ? item.excerpt : '';
        found.set(quote.toLowerCase(), { quote, name, kind, excerpt, actions: [...new Set(actions)].slice(0, 3) });
        if (found.size === 3) break;
    }
    return [...found.values()];
}

let active;
export function clearObjects(root) {
    if (root && active?.root !== root) return;
    if (!active) return;
    active.dialog?.close();
    for (const button of active.buttons) button.replaceWith(document.createTextNode(button.textContent));
    active.bar.remove();
    active = null;
}

function choose(item, owner) {
    if (owner.dialog?.open) return;
    if (owner !== active || !owner.current()) return;
    const dialog = document.createElement('dialog');
    owner.dialog = dialog;
    dialog.className = 'et-object-sheet';
    dialog.setAttribute('aria-label', item.name);
    const title = document.createElement('strong');
    title.textContent = item.name;
    dialog.append(title);
    if (item.kind) {
        dialog.dataset.prop = item.kind;
        const body = document.createElement('p');
        body.textContent = item.excerpt || item.name;
        dialog.append(body);
    }
    function button(text, fn) {
        const el = document.createElement('button');
        el.type = 'button';
        el.textContent = text;
        el.onclick = fn;
        dialog.append(el);
    }
    function draft(action) {
        dialog.close();
        const field = document.getElementById('send_textarea');
        if (!field || field.disabled || !owner.current()) return;
        const line = action ? '*' + action + '*': '«' + item.name + '» — ';
        field.value += (field.value.trim() ? '\n' : '') + line;
        field.dispatchEvent(new Event('input', { bubbles:true }));
        field.focus();
        field.setSelectionRange(field.value.length, field.value.length);
    }
    for (const action of item.actions) button(action, () => draft(action));
    if (!item.actions.length) button('Осмотреть', () => draft('Осматриваю предмет «' + item.name + '»'));
    const quote = item.excerpt || item.quote;
    const message = ctx().chat?.at(-1);
    const service = globalThis.ElephantChat;
    if (service?.canInspect?.(message,quote)) {
        button('Разобрать деталь…', () => {
            if (owner !== active || !owner.current()) return;
            dialog.close();
            service.inspectQuote(message,quote);
        });
    }
    button('Своё действие…', () => draft(''));
    button('Закрыть', () => dialog.close());
    dialog.onclose = () => dialog.remove();
    dialog.addEventListener('click', e => { if (e.target === dialog) dialog.close(); });
    document.body.append(dialog);
    dialog.showModal();
}

function mark(root, item, owner) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'et-object';
    button.setAttribute('aria-label', 'Действия · ' + item.name);
    button.onclick = event => { event.stopPropagation(); choose(item, owner); };
    if (item.kind) {
        button.dataset.prop = item.kind;
        button.textContent = kinds.get(item.kind) + '  ·  ' + item.name;
        button.title = item.name;
        owner.bar.append(button);
        return;
    }
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node; (node = walker.nextNode());) {
        if (node.parentElement.closest('button,a,pre,code,script,style,textarea,.eg-tracker-hidden,.et-speaker,[aria-hidden=true]')) continue;
        for (const phrase of [item.quote, item.name]) {
            const start = objectIndex(node.data, phrase);
            if (start < 0) continue;
            const target = node.splitText(start);
            target.splitText(phrase.length);
            target.replaceWith(button);
            button.append(target);
            owner.buttons.push(button);
            return;
        }
    }
    // A translated noun can have a different ending, or span several tags.
    button.textContent = item.name;
    owner.bar.append(button);
}

export function updateObjects(chat) {
    const c = ctx();
    const m = c.chat?.at(-1);
    const settings = c.extensionSettings?.elephant_stage;
    const raw = m?.extra?.elephant_game?.direction ?? m?.extra?.etDirection;
    const root = m && chat.querySelector('.mes[mesid="' + (c.chat.length - 1) + '"] .mes_text:not(.em-tr-live)');
    if (!root || m.is_user || m.is_system || settings?.sceneObjects === false || !raw?.objects?.length
        || raw.hash !== hashText(m.mes) || root.querySelector('textarea') || /^\s*(?:\(\(|\(?ooc\b|вне роли)/iu.test(visibleText(m.mes))) return clearObjects();
    if (active?.root === root && active.current() && active.raw === raw && active.buttons.every(b => root.contains(b))
        && (!active.bar.childElementCount || root.contains(active.bar))) return;
    clearObjects();
    const swipe = m.swipe_id, source = m.mes, translation = m.extra?.display_text;
    const owner = active = {
        root, raw, buttons: [], bar:document.createElement('div'),
        current: () => root.isConnected && ctx().chat?.at(-1) === m && m.mes === source && m.swipe_id === swipe
            && translation === m.extra?.display_text && !document.body.matches('.et-generating,.em-tr-veil'),
    };
    owner.bar.className = 'et-object-bar';
    for (const item of sceneObjects(raw.objects, source)) mark(root, item, owner);
    if (owner.bar.childElementCount) root.append(owner.bar);
}
