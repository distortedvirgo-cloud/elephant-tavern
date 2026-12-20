import { evidence, focusWords, priorLines, relation, shownQuote } from './director.js';
import { lieLine } from './lie.js';
import { chooseBeat } from './beats.js';
import { updateObjects, clearObjects } from './objects.js';
import { ctx } from '../stage/helper.js';
import { hashText } from '../memory/translate.js';
import { chips } from '../game/status.js';
import { cleanDirection, graphic } from './direction.js';

const key = s => String(s ?? '').trim().toLowerCase();
const tracker = /^\s*\[\s*🕐/u;
const ooc = /^\s*(?:\(\(|[([]?(?:ooc|вне роли)\s*[:：)\]–—-])/iu;
const colorKey = s => key(s).replace(/^#/, '');
const actor = /<!--\s*actor\b([^<>]*?)-->/i;
const valid = name => /^[\p{L}\p{M}\p{N} .’'_-]{1,48}$/u.test(name);
const rendered = new WeakMap();
const seen = new WeakMap();
const played = new WeakMap();
const pendingFx = new Map();

function reveal(entries) {
    for (const item of entries) {
        const block = item.target;
        const info = pendingFx.get(block);
        if (!info || (!item.isIntersecting && block.isConnected)) continue;
        observer.unobserve(block);
        pendingFx.delete(block);
        if (!block.isConnected) continue;
        if (info.art) {
            block.classList.add('et-live-art');
            continue;
        }
        if (played.get(info.message) === info.id) continue;
        block.classList.add('et-live-beat');
        played.set(info.message, info.id);
    }
}
const observer = typeof IntersectionObserver === 'function' ? new IntersectionObserver(reveal) : null;

function watchBeat(block, message, id) {
    if (played.get(message) === id) return;
    if (!observer) { block.classList.add('et-live-beat'); return; }
    pendingFx.set(block, { message, id });
    observer.observe(block);
}
const lines = text => String(text || '').replace(/([^\s])[^\S\n]*?(?=<!--\s*actor\b)/gi, '$1\n').split(/\r?\n|<br\s*\/?>/i)
    .filter(s => s.replace(/<[^>]*>/g, '').trim() && !tracker.test(s));

export function voiceIndex(table, source) {
    const names = new Map(), colors = new Map();
    function add(name, color) {
        if (!valid(name)) return;
        names.set(key(name), name);
        const id = colorKey(color);
        if (!/^[a-f\d]{6}$/.test(id)) return;
        colors.set(id, colors.has(id) && key(colors.get(id)) !== key(name) ? '' : name);
    }
    for (const v of Object.values(table || {})) if (v?.name) add(v.name, v.color);
    for (const m of source.matchAll(/<!--\s*voice\s+([^=<>]{1,48}?)\s*=\s*#?([a-f\d]{6})\s*-->/gi)) add(m[1].trim(), m[2]);
    return { names, colors };
}

export function identify(text, color, marker, hint, voices) {
    if (marker !== undefined) return valid(marker) ? marker.trim() : '';
    const label = text.trim().match(/^([\p{L}][\p{L}\p{M}’'_-]*(?: [\p{Lu}][\p{L}’'_-]*){0,2})\s*[:：]\s*\S/u)?.[1];
    if (label && !/^(?:система|рассказчик|system|narrator|ooc|время|место)$/i.test(label)
        && (voices.names.has(key(label)) || /^\p{Lu}/u.test(label))) return label;
    const known = voices.colors.get(colorKey(color));
    if (known) return known;
    if (typeof hint === 'string') return hint;
    const start = key(text).replace(/^[*—\s]+/u, '');
    for (const [id, name] of voices.names) {
        if (start.startsWith(id + ' ') || start.startsWith(id + ':')) return name;
    }
    return '';
}

// Preserve message formatting and extensions. Only split plain paragraphs;
// rich blocks, code, images and interactive elements retain their nodes.
function pieces(node, voices) {
    if (node.nodeName !== 'P' || node.querySelector('img,button,iframe,code,video,audio,input,details')) return [node];
    // Markdown can put every line break inside a single <em> or <strong>.
    // Clone ranges so each line keeps its own nested formatting.
    const breaks = [...node.querySelectorAll('br')];
    if (breaks.some(br => br.parentNode !== node)) {
        const rows = [];
        const range = document.createRange();
        range.setStart(node, 0);
        for (const br of [...breaks, null]) {
            if (br) range.setEndBefore(br);
            else range.setEnd(node, node.childNodes.length);
            const part = node.cloneNode(false);
            let content = range.cloneContents();
            for (let parent = range.commonAncestorContainer; parent !== node; parent = parent.parentNode) {
                const wrapper = parent.cloneNode(false);
                wrapper.append(content);
                content = wrapper;
            }
            part.append(content);
            if (part.textContent.trim()) rows.push(...pieces(part, voices));
            if (br) range.setStartAfter(br);
        }
        if (rows.length) return rows;
    }
    if (!node.querySelector('br,font[color]') && !node.textContent.includes(':')) return [node];
    const parts = [];
    let line = node.cloneNode(false), last = '';
    function flush() {
        if (line.textContent.trim()) parts.push(line);
        line = node.cloneNode(false);
        last = '';
    }
    for (const child of node.childNodes) {
        if (child.nodeName === 'BR') { flush(); continue; }
        if (child.nodeType === 3 && child.data.includes(':')) {
            let at = 0;
            for (const m of child.data.matchAll(/(?:^|\s)([\p{Lu}][\p{L}’'_-]{0,40}):(?=\s)/gu)) {
                if (!voices.names.has(key(m[1]))) continue;
                const start = m.index + m[0].indexOf(m[1]);
                line.append(child.data.slice(at, start));
                if (line.textContent.trim()) flush();
                at = start;
            }
            line.append(child.data.slice(at));
            continue;
        }
        const color = child.getAttribute?.('color') || child.querySelector?.('font[color]')?.getAttribute('color');
        if (color && last && colorKey(last) !== colorKey(color)) flush();
        if (color) last = color;
        line.append(child.cloneNode(true));
    }
    flush();
    return parts.length > 1 ? parts : [node];
}

function badge(block, name, statuses) {
    const header = document.createElement('div');
    header.className = 'et-speaker';
    header.dataset.name = name;
    header.setAttribute('aria-label', name);
    for (const s of statuses.slice(0, 3)) {
        const icon = document.createElement('span');
        icon.dataset.icon = s.icon;
        icon.title = s.name + ' · ' + s.left;
        icon.setAttribute('aria-label', icon.title);
        header.append(icon);
    }
    if (statuses.length) block.dataset.status = statuses[0].id.replace(/^ability:/, '');
    block.append(header);
}

function decorate(root, m, c, live) {
    const settings = c.extensionSettings?.elephant_stage || {};
    const source = String(m.mes || '');
    const display = String(m.extra?.display_text || source);
    const old = rendered.get(root);
    if (old?.failed && old.failed === m.mes) return;
    if (!old && (m.is_user || m.is_system || m.extra?.elephantAbilityReceipt)) {
        root.closest('.mes').classList.remove('et-separated');
        return;
    }
    const enabled = settings.separateVoices !== false && !m.is_user && !m.is_system && !m.extra?.elephantAbilityReceipt
        && !ooc.test(display.replace(/<!--[^]*?-->/g, '')) && !root.querySelector('textarea');
    const art = settings.effects !== false && settings.storyArt !== false;
    const snap = m.extra?.elephant_game;
    const raw = snap?.direction ?? m.extra?.etDirection;
    const direction = raw?.hash === hashText(source) ? cleanDirection(raw, source) : null;
    const indexInChat = art && direction && snap?.clue ? c.chat.indexOf(m) : -1;
    const clue = indexInChat > 0 && evidence(snap.clue, source, priorLines(c.chat, indexInChat), snap.state?.skills?.insight);
    const earlier = clue && c.chat.slice(Math.max(0,indexInChat-10), indexInChat).reverse().find(x => priorLines([x],1).some(t => t.includes(clue.before)));
    const before = earlier && shownQuote(earlier, clue.before);
    const now = before && shownQuote(m, clue.now);
    const signature = JSON.stringify([enabled, before, now, art, m.swipe_id, hashText(display), hashText(source), direction, snap?.exposed, snap?.state?.turn]);
    const intact = old?.blocks.length && old.blocks.every(b => b.parentNode === root);
    if (intact && old.signature === signature && !live) {
        if (old.beat && m === c.chat.at(-1) && root.classList.contains('et-animated') && !document.body.matches('.et-generating,.em-tr-veil')) {
            watchBeat(old.blocks[old.beat.index], m, hashText(source) + ':' + (m.swipe_id ?? 0) + old.beat.fx);
        }
        return;
    }
    clearObjects(root);
    if (intact) root.replaceChildren(...old.nodes);
    rendered.delete(root);
    const mes = root.closest('.mes');
    mes.classList.remove('et-separated');
    if (!enabled) return;
    const nodes = [...root.childNodes];
    const voices = voiceIndex(c.chatMetadata?.elephant_voices, source);
    const npcs = Object.values(snap?.state?.npcs || {});
    for (const npc of npcs) if (npc.name) voices.names.set(key(npc.name), npc.name);
    if (c.name2 && !c.groupId && valid(c.name2)) voices.names.set(key(c.name2), c.name2);
    const parts = nodes.map(node => pieces(node, voices));
    const rows = parts.flat().filter(n => n.textContent.trim() && !tracker.test(n.textContent)
        && (n.nodeType === 3 || n.nodeName === 'P'));
    if (!rows.length) return;
    const orig = lines(source), shown = lines(display);
    const match = rows.length === orig.length;
    const cast = direction?.cast.length === rows.length ? direction.cast : [];
    const aligned = match || cast.length > 0;
    const texts = rows.map(row => row.textContent);
    const exposed = art ? lieLine(texts, snap?.exposed?.hash === hashText(source) ? snap.exposed.proof : "") : -1;
    const beat = exposed >= 0 ? { index: exposed, fx: 'exposed' } : art && chooseBeat(texts, direction, aligned);
    const blocks = [];
    const turn = hashText(source) + ':' + (m.swipe_id ?? 0);
    const motion = art && !matchMedia('(prefers-reduced-motion: reduce)').matches;
    const animate = motion && !document.querySelector('.et-cue') && live && seen.get(m) !== turn && c.chat.at(-1) === m;
    const liveLayer = document.querySelector('.et-scene-art');
    if (liveLayer && liveLayer.dataset.turn !== turn && c.chat.at(-1) === m) liveLayer.remove();
    let linked = false, pulsed = false;
    const fragment = document.createDocumentFragment();
    let i = 0;
    for (const [index, node] of nodes.entries()) {
        if (node.nodeName === 'BR' && rows.length > 1) continue;
        for (const row of parts[index]) {
            if (!row.textContent.trim() || tracker.test(row.textContent) || !(row.nodeType === 3 || row.nodeName === 'P')) {
                fragment.append(row);
                continue;
            }
            const marked = (shown.length === rows.length && shown[i].match(actor)) || (match && orig[i].match(actor));
            const colors = new Set([...row.querySelectorAll?.('font[color]') || []].map(f => colorKey(f.getAttribute('color'))));
            const color = colors.size === 1 ? [...colors][0] : '';
            const name = colors.size > 1 ? '' : identify(row.textContent, color, marked?.[1], cast[i], voices);
            const block = document.createElement('div');
            block.className = name ? 'et-voice' : 'et-narration';
            const npc = npcs.find(n => key(n.name) === key(name));
            const ink = colorKey(c.chatMetadata?.elephant_voices?.[key(name)]?.color || npc?.color || color);
            if (/^[0-9a-f]{6}$/.test(ink)) block.style.setProperty('--voice', '#' + ink);
            if (name) badge(block, name, npc ? chips(npc) : []);
            if (row.querySelector?.('font[color],q') || /^[«"“—]/u.test(row.textContent.trim())) block.classList.add('et-spoken');
            const bond = animate && name && !pulsed && relation(snap?.notes, name);
            if (bond) {
                const header = block.querySelector('.et-speaker');
                header.dataset.bond = bond[0];
                header.title = bond[1];
                pulsed = true;
            }
            const word = !linked && now && row.textContent.includes(now) ? now : '';
            const accent = beat && beat.index === i && exposed < 0 && (direction?.focus && row.textContent.includes(direction.focus)
                ? direction.focus : ['cold','thought','fear','shout','stammer','hypnosis'].includes(beat.fx)
                    && row.textContent.match(/([\p{L}-]{3,24})(?=[!…]|[»”"])/u)?.[1]);
            const prose = word || accent ? row.cloneNode(true) : row;
            block.append(prose);
            if (word || accent) focusWords(block, word || accent, word ? 'clue' : beat.fx, word && { before });
            if (word) linked = true;
            blocks.push(block);
            fragment.append(block);
            i++;
            if (beat && beat.index === i - 1) block.dataset.beat = beat.fx;
            if (!art || direction?.artBeat !== i || !aligned || !direction.art) continue;
            const picture = graphic(direction.art);
            if (!picture) continue;
            if (!direction.overlay) {
                const frame = document.createElement('div');
                frame.className = 'et-illustration';
                frame.setAttribute('aria-hidden', 'true');
                frame.append(picture);
                if (animate && observer) {
                    pendingFx.set(frame, { art: true });
                    observer.observe(frame);
                } else if (animate) frame.classList.add('et-live-art');
                const slot = picture.querySelector('.et-line-slot');
                if (slot) {
                    frame.removeAttribute('aria-hidden');
                    frame.classList.add('et-framed');
                    slot.append(prose);
                }
                block.append(frame);
                if (!slot) block.insertBefore(frame, prose);
            } else if (animate && c.chat.at(-1) === m) {
                document.querySelector('.et-scene-art')?.remove();
                const layer = document.createElement('div');
                layer.className = 'et-scene-art';
                layer.dataset.turn = turn;
                layer.setAttribute('aria-hidden', 'true');
                layer.append(picture);
                document.body.append(layer);
                setTimeout(() => layer.remove(), 2200);
            }
        }
    }
    if (live) seen.set(m, turn);
    mes.classList.add('et-separated');
    root.classList.toggle('et-animated', motion);
    root.replaceChildren(fragment);
    rendered.set(root, { signature, nodes, blocks, beat });
    if (motion && beat && (live || root.matches('.em-live-p') || (m === c.chat.at(-1) && !document.body.matches('.et-generating,.em-tr-veil')))) {
        watchBeat(blocks[beat.index], m, turn + beat.fx);
    }
}

export function initBubbles() {
    const chat = document.getElementById('chat');
    if (!chat) return;
    const c = ctx(), events = c.eventTypes ?? c.event_types;
    const pending = new Set();
    const arrivals = new WeakSet();
    let scheduled = false;
    function flush() {
        scheduled = false;
        const busy = document.body.matches('.et-generating,.em-tr-veil');
        const context = ctx();
        const bottom = chat.scrollHeight - chat.scrollTop - chat.clientHeight < 28;
        for (const mes of pending) {
            if (!chat.contains(mes)) continue;
            const id = Number(mes.getAttribute('mesid'));
            const root = mes.querySelector('.mes_text:not(.em-tr-live)');
            const m = context.chat?.[id];
            if (m && root) {
                // A background generation must never block history or greetings.
                if (mes.querySelector('.em-tr-live') && document.body.classList.contains('em-tr-veil')) continue;
                const live = !busy && arrivals.delete(m);
                const backup = [...root.childNodes];
                try {
                    decorate(root, m, context, live);
                } catch (error) {
                    const old = rendered.get(root);
                    root.replaceChildren(...(old?.nodes || backup));
                    mes.classList.remove('et-separated');
                    rendered.delete(root);
                    console.warn('[Elephant] Cannot decorate message', error);
                    // Do not retry our own rollback on the next observer tick.
                    rendered.set(root, { signature: '', nodes: backup, blocks: [], failed: m.mes });
                }
            }
        }
        for (const block of pendingFx.keys()) {
            if (block.isConnected) continue;
            observer.unobserve(block);
            pendingFx.delete(block);
        }
        pending.clear();
        if (!busy) updateObjects(chat);
        if (bottom) chat.scrollTop = chat.scrollHeight;
    }
    function schedule() {
        if (!scheduled) { scheduled = true; requestAnimationFrame(flush); }
    }
    function refresh(id, live = false) {
        if (id === undefined) document.querySelector('.et-scene-art')?.remove();
        if (id === undefined) {
            for (const mes of chat.querySelectorAll('.mes[mesid]')) pending.add(mes);
        } else {
            const mes = chat.querySelector('.mes[mesid="' + Number(id) + '"]');
            if (!mes) return;
            pending.add(mes);
            const m = ctx().chat?.[id];
            if (m && live) arrivals.add(m);
        }
        schedule();
    }
    globalThis.ElephantCore.voices.refresh = refresh;
    globalThis.ElephantCore.voices.liveParagraph = (root, source, translated) => {
        if (!root || !root.closest('.mes')) return;
        const backup = [...root.childNodes];
        try {
            decorate(root, { mes: source, extra: { display_text: translated } }, ctx(), false);
        } catch (error) {
            root.replaceChildren(...backup);
            console.warn('[Elephant] Live paragraph', error);
        }
    };
    new MutationObserver(records => {
        for (const record of records) {
            const mes = record.target.closest?.('.mes[mesid]');
            if (mes && (record.target.matches('.mes_text') || record.target === mes)) pending.add(mes);
            for (const el of record.addedNodes) if (el.matches?.('.mes[mesid]')) pending.add(el);
        }
        if (pending.size || records.some(r => r.target === chat)) schedule();
    }).observe(chat, { childList: true, subtree: true, attributes: true, attributeFilter: ['mesid'] });
    let busy = document.body.matches('.et-generating,.em-tr-veil');
    new MutationObserver(() => {
        const next = document.body.matches('.et-generating,.em-tr-veil');
        if (busy && !next) refresh((ctx().chat?.length || 1) - 1);
        busy = next;
    }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    c.eventSource.on(events.CHAT_CHANGED, () => {
        document.querySelector('.et-scene-art')?.remove();
        refresh();
    });
    for (const type of [events.CHARACTER_MESSAGE_RENDERED, events.MESSAGE_UPDATED, events.MESSAGE_SWIPED]) {
        if (type) c.eventSource.on(type, id => refresh(Number(id)));
    }
    refresh();
}
