import { observations } from './place-memory.js';
import { calendar } from './interaction.js';
import dagre from '../../../lib/dagre/dagre-1.1.5.js';

import { buildPlaces, placeKey, gridLayout } from './place-history.js';

const width = 128;
const height = 56;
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

export function renderMap(panel, initial, chat, state, escape, travel) {
    const events = [...(state?.play?.news || []), ...calendar(state).map(row => ({ ...row, quote:row.at.slice(11,16) + ' · ' + row.quote }))];
    const news = new Map();
    for (const event of events) {
        const id = placeKey(event.place);
        if (!id) continue;
        if (!news.has(id)) news.set(id, []);
        news.get(id).push(event);
    }
    const newsAt = label => news.get(placeKey(label)) || [];
    const { nodes, current, route } = buildPlaces(initial, chat, state);
    const graph = placeGraph(nodes);
    panel.className = 'eg-atlas';
    panel.innerHTML = `<header><strong>Карта мест</strong><small>Открыто · ${nodes.length}</small></header>`;
    if (!graph.nodeCount()) {
        panel.insertAdjacentHTML('beforeend', '<p class="eg-muted">В этом чате пока не зафиксировано место действия.</p>');
        return;
    }
    const ids = graph.nodes();
    const size = graph.graph();
    panel.insertAdjacentHTML('beforeend', `
        ${ids.length > 12 ? '<input type="search" class="eg-find-place" aria-label="Поиск по названию" placeholder="Поиск по названию…"><div class="eg-place-results" hidden></div>' : ''}
        <div class="eg-map-tools">
            <select class="text_pole" aria-label="Найти место">${ids.map(id => `<option value="${id}">${escape(graph.node(id).label)}</option>`).join('')}</select>
            <button data-map="here" ${current === undefined ? 'disabled' : ''}>Где я</button>
        </div>
        ${events.length ? `<div class="eg-map-events">${nodes.filter(n => newsAt(n.label).length).map(n =>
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
                    return `<button class="eg-map-node" data-node="${id}" data-current="${id === current}" style="left:${node.x - width / 2}px;top:${node.y - height / 2}px;width:${width}px;height:${height}px" title="${escape(node.label)}">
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
    let selected = current ?? ids[0];
    let scale = 1;
    function zoom(value) {
        scale = Math.max(0.01, Math.min(2, value));
        spacer.style.width = size.width * scale + 'px';
        spacer.style.height = size.height * scale + 'px';
        plane.style.transform = `scale(${scale})`;
        const p = graph.node(selected);
        view.scrollTo(Math.max(0, p.x * scale - view.clientWidth / 2), Math.max(0, p.y * scale - view.clientHeight / 2));
        panel.querySelector('[data-map="fit"]').textContent = 'Вся карта · ' + Math.round(100 * scale) + '%';
    }
    function select(id, center) {
        panel.querySelector(`[data-node="${selected}"]`).setAttribute('aria-pressed', 'false');
        selected = id;
        picker.value = id;
        panel.querySelector(`[data-node="${id}"]`).setAttribute('aria-pressed', 'true');
        const { label, exits, arrivals, visits } = nodes[id];
        const path = route(id);
        const steps = new Set(path);
        const edges = new Set();
        for (let i = 1; i < path.length; i++) {
            edges.add(path[i - 1] + '-' + path[i]);
            edges.add(path[i] + '-' + path[i - 1]);
        }
        for (const el of plane.querySelectorAll('[data-path]')) {
            el.classList.toggle('eg-route', edges.has(el.dataset.path));
            if (el.classList.contains('eg-shortcut')) el.classList.toggle('eg-linked', el.dataset.path.split('-').includes(id));
        }
        for (const el of plane.querySelectorAll('[data-node]')) el.classList.toggle('eg-route', steps.has(el.dataset.node));
        const link = (to, symbol) => `<button data-exit="${to}">${symbol} ${escape(nodes[to].label)}</button>`;
        const back = [...arrivals].filter(from => !exits.has(from));
        const explore = !path.length && nodes[current]?.arrivals.has(id);
        const directions = path.length > 1
            ? `<div class="eg-route-steps">${path.map(at => escape(nodes[at].label)).join(' → ')}</div>`
            : id === current ? '' : '<small>Обратный путь пока не проверен.</small>';
        const next = explore ? id : path[1];
        const known = observations(state, label);
        const log = known.length ? `<details class="eg-place-history"><summary>Что здесь изменилось · ${known.length}</summary>
            ${known.map(row => `<small><time>${escape(row.at.slice(8,10))}.${escape(row.at.slice(5,7))} · ${escape(row.at.slice(11,16))}</time> ${escape(row.quote)}</small>`).join('')}</details>` : '';
        detail.innerHTML = `<b>${escape(label)} · посещений ${visits}</b>${newsAt(label).map(row => `<small>✉ ${escape(row.quote)}</small>`).join('')}${directions}
            ${next !== undefined && travel ? `<button class="eg-route-go" data-next="${next}" data-explore="${explore}">${explore ? 'Проверить путь' : 'Первый шаг'} → ${escape(nodes[next].label)}</button><small>Действие появится в поле ввода</small>` : ''}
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
        if (center) zoom(scale < 0.65 ? 0.9 : scale);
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
        if (button.dataset.next !== undefined) {
            travel?.(nodes[button.dataset.next].label, button.dataset.explore === 'true');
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
        if (panel.isConnected) zoom(Math.max(0.82, Math.min(1, view.clientWidth / size.width, view.clientHeight / size.height)));
    });
}
