import { appointmentMargin } from './appointments.js';
import { observations } from './place-memory.js';
import { calendar, quoteReader } from './interaction.js';
import dagre from '../../../lib/dagre/dagre-1.1.5.js';

import { buildPlaces, placeKey, gridLayout } from './place-history.js';
import { travelTime } from './checkpoints.js';
import { journeyOptions, journeyDraft, journeyEstimate, routeSteps } from './route-travel.js';

const width = 128;
const height = 60;
function placeGraph(nodes) {
    const graph = new dagre.graphlib.Graph();
    graph.setGraph({ rankdir: 'TB', nodesep: 24, ranksep: 44, marginx: 18, marginy: 20, ranker: 'tight-tree' });
    for (const node of nodes) graph.setNode(node.id, { ...node, width, height });
    for (const { id, exits } of nodes) {
        for (const to of exits) {
            if (graph.hasEdge(to, id)) graph.edge(to, id).both = true;
            else graph.setEdge(id, to, { both: false });
        }
    }
    if (nodes.length > 32 || graph.edgeCount() > 54) {
        const layout = gridLayout(nodes.length, width, height);
        Object.assign(graph.graph(), { width:layout.width, height:layout.height, grid:true });
        for (const id of graph.nodes()) Object.assign(graph.node(id), layout.positions[id]);
        for (const edge of graph.edges()) graph.edge(edge).points = layout.link(edge.v, edge.w);
    } else if (nodes.length) dagre.layout(graph);
    return graph;
}

export function renderMap(panel, initial, chat, state, escape, travel, { motion = false, focus = '' } = {}) {
    const read = quoteReader(state,chat);
    const events = [...(state?.play?.news || []), ...calendar(state).map(row => ({ ...row, quote:row.at.slice(11,16) + ' · ' + row.quote }))];
    const news = new Map();
    for (const event of events) {
        const id = placeKey(event.place);
        if (!id) continue;
        if (!news.has(id)) news.set(id, []);
        news.get(id).push(event);
    }
    const newsAt = label => news.get(placeKey(label)) || [];
    const atlas = buildPlaces(initial, chat, state);
    const { nodes, current } = atlas;
    const graph = placeGraph(nodes);
    panel.className = 'eg-atlas';
    panel.dataset.motion = String(motion);
    panel.replaceChildren();
    if (!graph.nodeCount()) {
        panel.insertAdjacentHTML('beforeend', '<p class="eg-muted">В этом чате пока не зафиксировано место действия.</p>');
        return;
    }
    const ids = graph.nodes();
    const size = graph.graph();
    const compass = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
        <circle cx="12" cy="12" r="9" stroke-dasharray="27.3 1"/><path d="M12 1V5M23 12H19M12 23V19M1 12H5"/>
        <g class="eg-needle"><path d="M12 5 15 13 12 19 9 13Z"/><path d="M12 5 15 13H9Z" fill="currentColor"/></g></svg>`;
    const marked = nodes.filter(n => newsAt(n.label).length);
    panel.insertAdjacentHTML('beforeend', `
        ${ids.length > 12 ? '<input type="search" class="eg-find-place" aria-label="Поиск по названию" placeholder="Поиск по названию…"><div class="eg-place-results" hidden></div>' : ''}
        <div class="eg-map-tools">
            <select class="text_pole" aria-label="Найти место">${ids.map(id => `<option value="${id}">${escape(graph.node(id).label)}</option>`).join('')}</select>
            <button data-map="here" aria-label="Где я" ${current === undefined ? 'disabled' : ''}>${compass} Где я</button>
        </div>
        ${marked.length ? `<div class="eg-map-events">${marked.map(n =>
            `<button data-exit="${n.id}">✉ ${escape(n.label)}</button>`).join('')}</div>` : ''}
        <div class="eg-map-view" tabindex="0" aria-label="Схема переходов">
            <div class="eg-map-size"><div class="eg-map-plane">
                <svg width="${size.width}" height="${size.height}" aria-hidden="true">
                    <defs><marker id="eg-map-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 Z" fill="#bac2ce"/></marker></defs>
                    ${graph.edges().map(edge => {
                        const { points, both } = graph.edge(edge);
                        return `<polyline ${size.grid && points.length > 2 ? 'class="eg-shortcut"' : ''} data-path="${edge.v}-${edge.w}" points="${points.map(p => p.x + ',' + p.y).join(' ')}" fill="none" stroke="#949ba7" stroke-width="2" marker-end="url(#eg-map-arrow)" ${both ? 'marker-start="url(#eg-map-arrow)"' : ''}/>`;
                    }).join('')}
                </svg>
                ${ids.map(id => {
                    const node = graph.node(id);
                    return `<button class="eg-map-node" tabindex="-1" aria-label="${escape(node.label + (id === current ? ' · Вы здесь' : ''))}" data-node="${id}" data-current="${id === current}" style="left:${node.x - width / 2}px;top:${node.y - height / 2}px;width:${width}px;height:${height}px" title="${escape(node.label)}">
                        <span>${newsAt(node.label).length ? '✉ ' : ''}${escape(node.label)}</span>${id === current ? '<small>Вы здесь</small>' : ''}
                    </button>`;
                }).join('')}
            </div></div>
        </div>
        <div class="eg-map-tools eg-map-scale"><button data-map="minus" aria-label="Уменьшить">−</button><button data-map="fit">Вся карта</button><button data-map="plus" aria-label="Увеличить">+</button></div>
        <div class="eg-map-detail" aria-live="polite"></div>`);
    const view = panel.querySelector('.eg-map-view');
    const plane = panel.querySelector('.eg-map-plane');
    const spacer = panel.querySelector('.eg-map-size');
    const picker = panel.querySelector('select');
    const detail = panel.querySelector('.eg-map-detail');
    let selected = nodes.find(node => focus && placeKey(node.label) === placeKey(focus))?.id ?? current ?? ids[0];
    const elements = new Map(Array.from(plane.querySelectorAll('[data-node]'), node => [node.dataset.node, node]));
    const lines = [...plane.querySelectorAll('[data-path]')];
    const pointer = panel.querySelector('.eg-needle');
    let scale = 1;
    let chosen;
    // Limit automatic zoom-out so the labels remain tap targets. For a long
    // route keep the destination centered and the ordered stops below it.
    function zoom(value, frame, animate = false) {
        const stops = frame?.length ? frame : [selected];
        const positions = stops.map(id => graph.node(id));
        const xs = positions.map(p => p.x);
        const ys = positions.map(p => p.y);
        const w = Math.max(...xs) - Math.min(...xs) + width + 28;
        const h = Math.max(...ys) - Math.min(...ys) + height + 28;
        const fit = Math.min(view.clientWidth / w, view.clientHeight / h);
        const whole = stops.length > 1 && fit >= .8;
        scale = Math.max(.01, Math.min(2, whole ? Math.min(fit, value) : value));
        const overview = scale < .55;
        plane.classList.toggle('eg-overview',overview);
        // Keep the entire labelled select available to keyboard navigation.
        // Tabbing through hundreds of scaled-down stops is not useful.
        const pin = elements.get(selected);
        pin.tabIndex = overview ? -1 : 0;
        if (overview && plane.contains(document.activeElement)) picker.focus({preventScroll:true});
        spacer.style.width = size.width * scale + 'px';
        spacer.style.height = size.height * scale + 'px';
        plane.style.transform = `scale(${scale})`;
        const p = graph.node(selected);
        const x = whole ? (Math.min(...xs) + Math.max(...xs)) / 2 : p.x;
        const y = whole ? (Math.min(...ys) + Math.max(...ys)) / 2 : p.y;
        view.scrollTo({
            left:Math.max(0, x * scale - view.clientWidth / 2),
            top:Math.max(0, y * scale - view.clientHeight / 2),
            behavior:motion && animate ? 'smooth' : 'instant',
        });
        panel.querySelector('[data-map="fit"]').textContent = 'Вся карта · ' + Math.round(100 * scale) + '%';
    }
    function select(id, center, option = 0) {
        elements.get(selected).setAttribute('aria-pressed', 'false');
        elements.get(selected).tabIndex = -1;
        selected = id;
        picker.value = id;
        elements.get(id).setAttribute('aria-pressed', 'true');
        elements.get(id).tabIndex = scale < .55 ? -1 : 0;
        const { label, exits, arrivals, visits } = nodes[id];
        const variants = journeyOptions(state,atlas,id);
        chosen = variants[option] || variants[0];
        const { trip, ids:path, warning } = chosen;
        const steps = new Set(path);
        const edges = new Map();
        const from = graph.node(current);
        const to = graph.node(id);
        const bearing = !from || id === current ? 32 : Math.round(90 + Math.atan2(to.y - from.y, to.x - from.x) * 180 / Math.PI);
        pointer.style.transform = 'rotate(' + bearing + 'deg)';
        for (let i = 1; i < path.length; i++) {
            edges.set(path[i - 1] + '-' + path[i], 1);
            edges.set(path[i] + '-' + path[i - 1], -1);
        }
        for (const el of lines) {
            el.classList.toggle('eg-reverse', edges.get(el.dataset.path) === -1);
            el.classList.toggle('eg-route', edges.has(el.dataset.path));
            if (el.classList.contains('eg-shortcut')) el.classList.toggle('eg-linked', el.dataset.path.split('-').includes(id));
        }
        for (const [key, el] of elements) el.classList.toggle('eg-route', steps.has(key));
        const link = (to, symbol) => `<button data-exit="${to}">${symbol} ${escape(nodes[to].label)}</button>`;
        const back = [...arrivals].filter(from => !exits.has(from));
        const newsList = panel.querySelector('.eg-map-events');
        if (newsList) {
            for (const button of newsList.children) button.hidden = button.dataset.exit === id;
            newsList.hidden = marked.length === 1 && marked[0].id === id;
        }
        const options = variants.length < 2 ? '' : `<div class="eg-itineraries" role="group" aria-label="Варианты пути">${variants.map((item,i) =>
            `<button data-variant="${i}" aria-pressed="${item === chosen}">${i ? 'Обход' : 'Обычный'}${item.trip.minutes ? ' · ' + travelTime(item.trip.minutes) : ''}</button>`).join('')}</div>`;
        const caution = warning ? `<details class="eg-warning"><summary>Преграда · ${escape(warning.place)}</summary>${escape(read(warning.quote,warning.source))}</details>` : '';
        const estimate = journeyEstimate(state,trip);
        const margin = appointmentMargin(state,trip);
        const directions = path.length > 1
            ? `<div class="eg-route-steps">${routeSteps(trip.path).map(place => escape(place)).join(' → ')}</div>`
            : id === current ? '' : trip?.explore ? '<small>Обратный путь пока не проверен.</small>' : '<small>Отсюда нет известного маршрута.</small>';
        const known = observations(state, label);
        const log = known.length ? `<details class="eg-place-history"><summary>Что здесь изменилось · ${known.length}</summary>
            ${known.map(row => `<small><time>${escape(row.at.slice(8,10))}.${escape(row.at.slice(5,7))} · ${escape(row.at.slice(11,16))}</time> ${escape(read(row.quote,row.source))}</small>`).join('')}</details>` : '';
        detail.innerHTML = `<div class="eg-stop-head"><b>${escape(label)}</b><small>Визитов · ${visits}</small></div>${options}${directions}${caution}
            ${estimate ? `<small class="eg-route-eta">${escape(estimate)}</small>` : ''}
            ${margin ? `<small class="eg-arrival-margin">${escape(margin)}</small>` : ''}
            ${trip && travel ? `<button class="eg-route-go" data-next="${id}">${trip.explore ? 'Проверить путь' : 'Наметить путь'} → ${escape(label)}</button><small class="eg-route-hint">Маршрут можно изменить перед отправкой</small>` : ''}
            ${newsAt(label).map(row => `<small>✉ ${escape(read(row.quote,row.source))}</small>`).join('')}
            ${log}
            ${exits.size ? '<small>Пройденные выходы</small>' + [...exits].map(to => link(to, '→')).join('') : ''}
            ${back.length ? '<small>Входы · возврат не проверен</small>' + back.map(from => link(from, '←')).join('') : ''}`;
        const history = detail.querySelector('.eg-place-history');
        if (history) history.ontoggle = () => {
            if (!history.open || !history.isConnected) return;
            const sheet = panel.closest('.eg-sheet-body');
            if (!sheet) return;
            const box = history.getBoundingClientRect();
            const bounds = sheet.getBoundingClientRect();
            sheet.scrollTop += Math.max(0,Math.min(box.top - bounds.top, box.bottom - bounds.bottom + 12));
        };
        if (center) zoom(scale < .8 ? 1 : scale, path, true);
        else if (path.length > 1 && scale <= 1) zoom(scale, path, true);
    }
    const fit = () => zoom(Math.min(1, view.clientWidth / size.width, view.clientHeight / size.height));
    const search = panel.querySelector('.eg-find-place');
    const results = panel.querySelector('.eg-place-results');
    if (search) search.oninput = () => {
        const query = placeKey(search.value);
        results.hidden = !query;
        if (!query) return;
        const found = nodes.filter(node => placeKey(node.label).includes(query)).slice(0, 40);
        results.innerHTML = found.map(node => `<button data-exit="${node.id}">${escape(node.label)}</button>`).join('')
            || '<small>Такого места пока нет на карте</small>';
    };
    panel.onclick = event => {
        const button = event.target.closest('button');
        if (!button) return;
        if (search && !results.hidden) {
            results.hidden = true;
            search.value = '';
            search.blur();
        }
        if (button.dataset.variant !== undefined) {
            const index = Number(button.dataset.variant);
            select(selected, true, index);
            detail.querySelector('[data-variant="' + index + '"]')?.focus({ preventScroll:true });
            return;
        }
        if (button.dataset.next !== undefined) {
            const trip = chosen?.trip;
            if (trip && selected === button.dataset.next) travel?.(trip.path.at(-1), Boolean(trip.explore), journeyDraft(trip));
            return;
        }
        if (button.dataset.node !== undefined) select(button.dataset.node, scale < 0.65);
        if (button.dataset.exit !== undefined) select(button.dataset.exit, true);
        switch (button.dataset.map) {
            case 'here': select(current, true); break;
            case 'fit': fit(); break;
            case 'plus': zoom(scale * 1.4); break;
            case 'minus': zoom(scale / 1.4); break;
        }
    };
    picker.onchange = () => select(picker.value, true);
    select(selected, false);
    requestAnimationFrame(() => {
        if (panel.isConnected) {
            const fit = Math.min(1, view.clientWidth / size.width, view.clientHeight / size.height);
            zoom(fit >= .82 ? fit : 1, chosen.ids);
        }
    });
}
