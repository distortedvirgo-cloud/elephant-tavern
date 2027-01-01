import { evidence, focusWords, priorLines, relation, shownQuote } from './director.js';
import { lieLine } from './lie.js';
import { chooseBeat, speechCues } from './beats.js';
import { wordPlan, playWords } from './words.js';
import { playDepth } from './depth.js';
import { updateObjects, clearObjects } from './objects.js';
import { ctx } from '../stage/helper.js';
import { hashText } from '../memory/translate.js';
import { chips } from '../game/status.js';
import { actorLines, deliveries, explicitBeat } from './delivery.js';
import { trimAttribution } from './attribution.js';
import { cleanDirection, graphic } from './direction.js';

const key = s => String(s ?? '').trim().toLowerCase();
const tracker = /^\s*\[\s*🕐/u;
const ooc = /^\s*(?:\(\(|[([]?(?:ooc|вне роли)\s*[:：)\]–—-])/iu;
const colorKey = s => key(s).replace(/^#/, '');
const valid = name => /^[\p{L}\p{M}\p{N} .’'_-]{1,48}$/u.test(name);
const rendered = new WeakMap();
const seen = new WeakMap();
const played = new WeakMap();
const streams = new WeakMap();
const pendingFx = new Map();

function clearVision() {
    document.querySelector('.et-vision')?.remove();
}

// Only once per visible line, including when a late tracker report rebuilds
// the bubbles. A single main beat may also use the scene depth layer.
function playedLine(block, message, id) {
    const record = played.get(message);
    return record?.id === id && (record.lines.size >= 3 || record.lines.has(block.dataset.etLine));
}

function lightBeat(block, message, id) {
    if (playedLine(block, message, id) || document.hidden || ctx().chat?.at(-1) !== message) return;
    if (typeof id !== 'symbol' && document.body.matches('.em-tr-veil,.et-generating')) return;
    if (played.get(message)?.id !== id) played.set(message, { id, lines:new Set(), main:false });
    const record = played.get(message);
    record.lines.add(block.dataset.etLine);
    playWords(block);
    const effect = block.dataset.beat;
    if (!effect || record.main) return;
    record.main = true;
    block.classList.add('et-live-beat');
    playDepth(block, effect);
    if (!['blackout','wake'].includes(effect) || document.querySelector('.et-cue,.et-vision,dialog[open]')) return;
    // This vignette covers the visible story only. Never darken the controls,
    // hide selectable text, or pay to blur a whole chat history on the GPU.
    const rect = document.getElementById('chat').getBoundingClientRect();
    const layer = document.createElement('div');
    layer.className = 'et-vision et-vision-' + effect;
    layer.setAttribute('aria-hidden', 'true');
    Object.assign(layer.style, { top:rect.top + 'px', left:rect.left + 'px', width:rect.width + 'px', height:rect.height + 'px' });
    document.body.append(layer);
    setTimeout(() => layer.remove(), 1220);
}

function reveal(entries) {
    for (const item of entries) {
        const target = item.target;
        const info = pendingFx.get(target);
        if (!info || (!item.isIntersecting && target.isConnected)) continue;
        observer.unobserve(target);
        pendingFx.delete(target);
        if (!target.isConnected) continue;
        if (info.art) {
            target.classList.add('et-live-art');
            continue;
        }
        lightBeat(info.block, info.message, info.id);
    }
}
const observer = typeof IntersectionObserver === 'function' ? new IntersectionObserver(reveal) : null;

function watchBeats(blocks, message, id) {
    // Translation displays finished paragraphs before the rest of the
    // answer. Share one animation budget with the eventual full message.
    const stream = blocks[0]?.closest('.em-tr-live');
    if (stream) {
        const c = ctx();
        message = c.chat[Number(stream.closest('.mes').getAttribute('mesid'))];
        if (!message || message !== c.chat.at(-1)) return;
        if (!streams.has(stream)) streams.set(stream, Symbol());
        id = streams.get(stream);
    } else {
        const prior = played.get(message);
        if (typeof prior?.id === 'symbol') prior.id = id;
    }
    for (const block of blocks) {
        if (!block.dataset.etLine || playedLine(block, message, id)) continue;
        if (!observer) { lightBeat(block, message, id); continue; }
        // A long paragraph may be on screen before the chosen word is.
        const target = block.querySelector('.et-focus') || block;
        pendingFx.set(target, { block, message, id });
        observer.observe(target);
    }
}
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

function badge(block, name, statuses, interactive) {
    const header = document.createElement('div');
    header.className = 'et-speaker';
    header.dataset.name = name;
    header.setAttribute('aria-label', name);
    if (interactive) {
        header.tabIndex = 0;
        header.setAttribute('role','button');
        header.setAttribute('aria-label', 'Действия с персонажем ' + name);
    }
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

function deliveryBadge(block, fx, art) {
    const [label, icon] = deliveries[fx];
    const header = block.querySelector('.et-speaker');
    header.setAttribute('aria-label', header.getAttribute('aria-label') + ', ' + label);
    if (!art) {
        header.append(' · ' + label);
        return;
    }
    block.dataset.delivery = fx;
    const mark = document.createElement('i');
    mark.className = 'et-delivery-icon fa-solid fa-' + icon;
    mark.title = label;
    mark.setAttribute('aria-hidden', 'true');
    header.append(mark);
}

// Work on a display clone. Keep the original text, nested formatting, history,
// evidence, and translation anchors available when a view is rebuilt.
function cropSpeech(node, { start, end }) {
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    let offset = 0;
    for (let t = walker.nextNode(); t; t = walker.nextNode()) {
        const length = t.length;
        t.data = t.data.slice(Math.max(0, start - offset), Math.max(0, end - offset));
        offset += length;
    }
}

// Old marked dialogue must remain understandable if split bubbles are turned off.
function plainSpeech(root, rows, parts, marks, nodes, signature) {
    if (!marks.some(m => m?.name)) return;
    const labels = new Map();
    for (const [i, mark] of marks.entries()) {
        if (!mark?.name) continue;
        const row = rows[i];
        const text = key(row.textContent);
        const name = key(mark.name);
        if (!mark.fx && (text.startsWith(name + ' ') || text.startsWith(name + ':'))) continue;
        const copy = row.cloneNode(true);
        const label = mark.name + (mark.fx ? ' (' + deliveries[mark.fx][0] + ')' : '') + ': ';
        if (row.nodeType === 3) copy.insertData(0, label);
        else copy.prepend(label);
        labels.set(row, copy);
    }
    if (!labels.size) return;
    const blocks = parts.flat().map(n => labels.get(n) || n);
    root.replaceChildren(...blocks);
    rendered.set(root, { signature, nodes, blocks });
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
    const story = !m.is_user && !m.is_system && !m.extra?.elephantAbilityReceipt
        && !ooc.test(display.replace(/<!--[^]*?-->/g, '')) && !root.querySelector('textarea');
    const enabled = story && settings.separateVoices !== false;
    const art = settings.effects !== false && settings.storyArt !== false;
    const snap = m.extra?.elephant_game;
    const raw = snap?.direction ?? m.extra?.etDirection;
    const direction = raw?.hash === hashText(source) ? cleanDirection(raw, source) : null;
    const indexInChat = art && direction && snap?.clue ? c.chat.indexOf(m) : -1;
    const clue = indexInChat > 0 && evidence(snap.clue, source, priorLines(c.chat, indexInChat), snap.state?.skills?.insight);
    const earlier = clue && c.chat.slice(Math.max(0,indexInChat-10), indexInChat).reverse().find(x => priorLines([x],1).some(t => t.includes(clue.before)));
    const before = earlier && shownQuote(earlier, clue.before);
    const now = before && shownQuote(m, clue.now);
    const active = c.chatMetadata?.elephant_game?.active;
    const turn = hashText(source) + ':' + (m.swipe_id ?? 0);
    const signature = JSON.stringify([story, enabled, before, now, active, art, turn, hashText(display), direction, snap?.exposed, snap?.state?.turn]);
    const intact = old?.blocks.length && old.blocks.every(b => b.parentNode === root);
    if (intact && old.signature === signature && (!live || played.get(m)?.id === turn)) {
        if (old.beat && m === c.chat.at(-1) && root.classList.contains('et-animated') && !document.body.matches('.et-generating,.em-tr-veil')) {
            watchBeats(old.blocks, m, turn);
        }
        return;
    }
    clearObjects(root);
    if (intact) root.replaceChildren(...old.nodes);
    rendered.delete(root);
    const mes = root.closest('.mes');
    mes.classList.remove('et-separated');
    if (!story || (!enabled && !/<!--\s*actor\b/i.test(source))) return;
    const nodes = [...root.childNodes];
    const voices = voiceIndex(c.chatMetadata?.elephant_voices, source);
    const npcs = Object.values(snap?.state?.npcs || {});
    for (const npc of npcs) if (npc.name) voices.names.set(key(npc.name), npc.name);
    if (c.name2 && !c.groupId && valid(c.name2)) voices.names.set(key(c.name2), c.name2);
    const parts = nodes.map(node => pieces(node, voices));
    const rows = parts.flat().filter(n => n.textContent.trim() && !tracker.test(n.textContent)
        && (n.nodeType === 3 || n.nodeName === 'P'));
    if (!rows.length) return;
    const orig = actorLines(source);
    const shown = display === source ? orig : actorLines(display);
    const match = rows.length === orig.length;
    const marks = rows.map((_, i) => (match ? orig[i] : undefined) ?? (shown.length === rows.length ? shown[i] : undefined));
    if (!enabled) return plainSpeech(root, rows, parts, marks, nodes, signature);
    const cast = direction?.cast.length === rows.length ? direction.cast : [];
    const aligned = match || cast.length > 0;
    const texts = rows.map(row => row.textContent);
    const exposed = art ? lieLine(texts, snap?.exposed?.hash === hashText(source) ? snap.exposed.proof : "") : -1;
    const marked = marks.map(m => m?.name);
    const actors = marked.map((name,i) => name ?? cast[i]);
    const cues = art && speechCues(texts, actors);
    if (art) marks.forEach((m, i) => { if (m?.fx) cues.set(i, m.fx); });
    const beat = exposed >= 0 ? { index: exposed, fx: 'exposed' }
        : art && explicitBeat(chooseBeat(texts, direction, aligned, actors, cues), marks);
    const words = beat && wordPlan(texts, beat, direction, cues);
    const blocks = [];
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
            const colors = new Set([...row.querySelectorAll?.('font[color]') || []].map(f => colorKey(f.getAttribute('color'))));
            const color = colors.size === 1 ? [...colors][0] : '';
            const name = colors.size > 1 ? '' : identify(row.textContent, color, marked[i], cast[i], voices);
            const block = document.createElement('div');
            block.className = name ? 'et-voice' : 'et-narration';
            const npc = npcs.find(n => key(n.name) === key(name));
            const ink = colorKey(c.chatMetadata?.elephant_voices?.[key(name)]?.color || npc?.color || color);
            if (/^[0-9a-f]{6}$/.test(ink)) block.style.setProperty('--voice', '#' + ink);
            if (name) badge(block, name, npc ? chips(npc) : [], active && npc);
            if (row.querySelector?.('font[color],q') || /^[«"“—]/u.test(row.textContent.trim())) block.classList.add('et-spoken');
            const bond = animate && name && !pulsed && relation(snap?.notes, name);
            if (bond) {
                const header = block.querySelector('.et-speaker');
                header.dataset.bond = bond[0];
                header.title = bond[1];
                pulsed = true;
            }
            const word = !linked && now && row.textContent.includes(now) ? now : '';
            const accent = words && !row.querySelector?.('button,iframe,input,video,audio,details') && words.get(i);
            // A plain "Name: …" would repeat the new speaker button. Hide
            // only that exact prefix on a display clone, including after swipes.
            const prefix = name && row.nodeName === 'P' && row.textContent.match(/^\s*([^:：]{1,48})[:：]\s*/u);
            const duplicate = prefix && key(prefix[1]) === key(name) && row.textContent.length > prefix[0].length;
            const fx = marks[i]?.fx || (art && (cues.get(i) || (beat?.index === i && beat.fx)));
            const range = name && !duplicate && !word && !direction?.objects?.length && exposed !== i
                && row.nodeName === 'P' && !row.querySelector('a,button,iframe,code,input,img,video,audio,details,[lang]')
                && trimAttribution(row.textContent, name, fx);
            if (name && (marks[i]?.fx || (range && ['whisper','shout'].includes(fx)))) deliveryBadge(block, fx, art);
            const prose = word || accent || duplicate || range ? row.cloneNode(true) : row;
            if (range) cropSpeech(prose, range);
            if (duplicate) prose.normalize();
            if (duplicate && prose.firstChild?.nodeType === 3 && prose.firstChild.data.startsWith(prefix[0])) {
                const label = document.createElement('span');
                label.hidden = true;
                label.setAttribute('aria-hidden','true');
                const first = prose.firstChild;
                first.splitText(prefix[0].length);
                first.replaceWith(label);
                label.append(first);
            }
            block.append(prose);
            if (word) linked = !!focusWords(block, word, 'clue', { before, earlier, message:m, raw:clue });
            else if (accent && focusWords(block, accent.phrase, accent.fx)) block.classList.add('et-word-accent');
            if (accent || beat?.index === i) block.dataset.etLine = hashText(row.textContent.trim());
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
        watchBeats(blocks, m, turn);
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
    document.addEventListener('visibilitychange', () => {
        if (!document.hidden && ctx().chat?.length) refresh(ctx().chat.length - 1);
    });
    c.eventSource.on(events.CHAT_CHANGED, () => {
        document.querySelector('.et-scene-art')?.remove();
        document.querySelector('.et-cue')?.remove();
        clearVision();
        refresh();
    });
    for (const type of [events.GENERATION_STARTED,events.MESSAGE_SWIPED,events.MESSAGE_EDITED,events.MESSAGE_DELETED]) {
        if (type) c.eventSource.on(type, clearVision);
    }
    for (const type of [events.CHARACTER_MESSAGE_RENDERED, events.MESSAGE_UPDATED, events.MESSAGE_SWIPED]) {
        if (type) c.eventSource.on(type, id => refresh(Number(id)));
    }
    refresh();
}
