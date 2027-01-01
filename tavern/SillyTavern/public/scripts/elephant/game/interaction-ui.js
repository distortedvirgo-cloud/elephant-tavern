import { glyph } from './glyphs.js';
import { daylight } from './transition.js';
import { planAction } from './appointments.js';
import { bypass } from './flow.js';
import { relevantMemory, approaches, calendar, recall, resolveTask, sharedDebts } from './interaction.js';

function element(parent, tag, content, action) {
    const node = document.createElement(tag);
    node.textContent = content;
    if (action) {
        node.type = 'button';
        node.onclick = action;
    }
    parent.append(node);
    return node;
}

function sheet(title, current) {
    document.querySelector('dialog.eg-play[open]')?.close();
    const modal = element(document.body, 'dialog', '');
    modal.className = 'eg-play';
    modal.setAttribute('aria-label', title);
    const head = element(modal, 'header', '');
    const back = element(head, 'button', '‹', () => modal.stepBack());
    back.setAttribute('aria-label', 'Назад');
    back.hidden = true;
    const heading = element(head, 'strong', title);
    let previous;
    modal.stepBack = () => previous ? previous() : modal.close();
    modal.oncancel = event => {
        if (previous) { event.preventDefault(); previous(); }
    };
    element(head, 'button', '×', () => modal.close()).setAttribute('aria-label', 'Закрыть');
    const main = element(modal, 'section', '');
    modal.onclose = () => modal.remove();
    modal.showModal();
    const button = (label, fn) => element(main, 'button', label, () => {
        if (!current()) { modal.close(); return; }
        fn();
    });
    function draft(line, commit, standalone = false) {
        const input = document.getElementById('send_textarea');
        if (!current() || !input || input.disabled) return;
        if (input.value.trim() && (commit || standalone)) {
            const warning = main.querySelector('[role="alert"]') || element(main, 'small', 'Сначала отправь или очисти черновик.');
            warning.setAttribute('role', 'alert');
            modal.scrollTop = modal.scrollHeight;
            return;
        }
        if (commit && !commit()) { modal.close(); return; }
        modal.close();
        input.value += (input.value.trim() ? '\n' : '') + line;
        input.dispatchEvent(new Event('input', { bubbles:true }));
        input.focus();
    }
    const reset = (caption = title, parent) => {
        main.replaceChildren();
        head.querySelector('.eg-scene-watch')?.remove();
        modal.scrollTop = 0;
        heading.textContent = caption;
        modal.setAttribute('aria-label', caption);
        previous = parent;
        back.hidden = !parent;
        if (document.activeElement === document.body) (parent ? back : head.lastElementChild).focus({preventScroll:true});
    };
    return { main, modal, reset, button, draft };
}

export { sheet as sceneSheet };

function mini(ui, task, save, back, read) {
    const { main, modal, reset, button, draft } = ui;
    const { steps, kind, title } = task;
    modal.dataset.kind = kind;
    modal.style.setProperty('--play-accent', task.accent);
    reset(title, back);
    const restart = () => mini(ui, task, save, back, read);
    element(main, 'p', read(task.quote));
    if (['terminal','ritual','mix'].includes(kind)) {
        const order = [];
        const sequence = element(main, 'div', '');
        const icons = { terminal:['⌁','⊞','⌬','⌖','▤'], ritual:['✧','☽','✵','☼','◈'], mix:['◒','♧','◓','✣','♢'] }[kind];
        steps.forEach((value,i) => {
            const row = element(sequence, 'div', '');
            element(row,'i',icons[i]);
            element(row,'span',value);
            element(row,'small',String(i+1).padStart(2,'0'));
        });
        sequence.className = 'eg-play-sequence';
        element(main, 'small', {terminal:'Запомни сигнал и повтори код.',ritual:'Восстанови цепочку по знакам рун.',mix:'Добавь ингредиенты по рецепту. Последний шаг можно отменить.'}[kind]);
        button('Начать', () => {
            reset(title, restart);
            if (kind === 'mix') {
                element(main, 'small', 'Рецепт');
                element(main, 'p', steps.join(' → '));
            } else if (kind === 'ritual') {
                const symbols = element(main, 'div', '');
                symbols.className = 'eg-play-runes';
                symbols.setAttribute('aria-hidden', 'true');
                steps.forEach((_,i) => element(symbols, 'span', icons[i]));
            }
            const progress = element(main, 'progress', '');
            progress.max = steps.length;
            progress.value = 0;
            const display = element(main, 'p', 'Выбери первый элемент');
            const shuffled = steps.map((_,i) => i);
            for (let i = shuffled.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
            }
            if (shuffled.every((v,i) => v === i)) shuffled.reverse();
            const controls = element(main, 'div', '');
            controls.className = 'eg-play-grid';
            const keys = [];
            const update = () => {
                progress.value = order.length;
                display.textContent = order.length ? order.map(i => steps[i]).join(' → ') : 'Выбери первый элемент';
                main.querySelectorAll('.eg-play-runes span').forEach((el,i) => el.classList.toggle('eg-lit', i < order.length));
                if (undo) undo.disabled = !order.length;
            };
            const undo = kind === 'mix' ? button('Убрать последний', () => {
                keys[order.pop()].disabled = false;
                update();
            }) : null;
            if (undo) undo.disabled = true;
            for (const index of shuffled) {
                const key = button(steps[index], () => {
                    key.disabled = true;
                    order.push(index);
                    update();
                    if (order.length !== steps.length) return;
                    const result = resolveTask(task, order);
                    draft(result.draft, () => save(order));
                    if (modal.open) {
                        order.pop();
                        key.disabled = false;
                        update();
                    }
                });
                keys[index] = key;
                if (kind === 'ritual') {
                    key.dataset.rune = icons[index];
                    key.setAttribute('aria-label', steps[index]);
                }
                controls.append(key);
            }
        }).className = 'eg-primary';
        const option = bypass(task);
        button('Проверка навыка · ' + (kind === 'ritual' ? 'Воля' : 'Знание'), () => draft(option.draft, null, true));
    } else if (kind === 'bargain') {
        element(main, 'small', 'Выбери аргумент');
        steps.forEach(move => button(move, () => {
            reset(title, restart);
            element(main, 'p', move);
            element(main, 'small', 'Что предложить взамен?');
            (task.offers || []).forEach(offer => {
                button(offer, () => draft('*' + title + '. Мой довод — ' + move + '. В обмен предлагаю ' + offer + '.*'));
            });
            button('Своё предложение', () => draft('Мой довод — «' + move + '». В обмен предлагаю '));
            button('Без уступки', () => draft('*' + title + '. Предлагаю обсудить ' + move + '.*'));
        }));
    } else if (kind === 'cards') {
        element(main, 'p', 'Старшая карта выигрывает. Откроем карты при отправке хода.');
        const hand = element(main, 'div', '');
        hand.className = 'eg-play-hand';
        steps.forEach((move, i) => {
            const card = button(move, () => {
                const order = [i];
                draft(resolveTask(task, order).draft, () => save(order));
            });
            card.dataset.suit = ['♠','♥','♣','♦','✦'][i];
            hand.append(card);
        });
    } else {
        const grid = element(main, 'div', '');
        grid.className = 'eg-play-grid';
        const verb = kind === 'chat' ? 'Проверяю переписку' : 'Внимательно осматриваю';
        steps.forEach((part,i) => {
            const choice = button(part, () => {
                reset(part, restart);
                if (task.excerpts?.[i]) element(main,'p',read(task.excerpts[i])).className = 'eg-play-clue';
                button(kind === 'chat' ? 'Прочитать' : 'Изучить', () => draft('*' + verb + ' — ' + part + '.*'));
                if (kind === 'chat') button('Ответить', () => draft('*Отвечаю в переписке «' + part + '».* '));
                else button('Проверить, нет ли следов', () => draft('*Ищу следы — ' + part + '.*'));
            });
            grid.append(choice);
        });
    }
}

// The clock is decorative: the time and place remain selectable text.
function sceneHeading(modal, state) {
    if (!daylight(state.time)) return;
    const dial = document.createElement('span');
    dial.className = 'eg-scene-watch';
    dial.dataset.light = daylight(state.time);
    dial.setAttribute('aria-hidden','true');
    const [hour,minute] = state.time.slice(11,16).split(':').map(Number);
    if (!Number.isInteger(hour) || !Number.isInteger(minute)) return;
    dial.innerHTML = `<svg viewBox="0 0 48 48" fill="none" stroke="currentColor">
        <circle cx="24" cy="24" r="20" stroke-opacity=".33"/>
        <circle cx="24" cy="24" r="17" pathLength="120" stroke-width="2.5" stroke-dasharray="1 9" stroke-dashoffset=".5"/>
        <path stroke-linecap="round" stroke-width="2.5" transform="rotate(${(hour%12)*30 + minute*.5} 24 24)" d="M24 24V15"/>
        <path stroke-linecap="round" stroke-width="1.5" transform="rotate(${minute*6} 24 24)" d="M24 26V11"/>
        <circle cx="24" cy="24" r="2" fill="currentColor"/></svg>`;
    const heading = modal.querySelector('header strong');
    heading.before(dial);
    const line = element(heading, 'time', [state.time.slice(11,16),state.location].filter(Boolean).join(' · '));
    line.dateTime = state.time;
}

export function openPlay(state, callbacks, person) {
    const ui = sheet('В сцене', callbacks.current);
    const { main, reset, button, draft, modal } = ui;
    const play = state.play || {};
    const read = (quote,source = play.source) => callbacks.quote ? callbacks.quote(quote,source) : quote;
    const act = action => draft(/^[«"*]/.test(action) ? action : '*' + action + '*');
    const people = Object.values(state.npcs).filter(n => n.present);
    const dates = calendar(state);
    const recent = !callbacks.waiting && callbacks.rememberObjects ? (play.props || []).filter(p => !callbacks.objects.some(item => item.name === p.name)) : [];
    const quiet = label => element(main, 'small', label);
    const detail = (title, parent, fn) => () => { reset(title, parent); fn(); };
    function talk(n, parent) {
        const back = () => talk(n, parent);
        reset(n.name, parent);
        const together = n.present && !state.enc && !callbacks.waiting;
        if (n.court?.concern) element(main, 'p', '«' + n.court.concern + '»');
        if (together) {
            for (const [label,line] of approaches(n, callbacks.topics ? play : {})) button(label, () => draft(line));
            if (!n.court?.pause) button('Своя реплика', () => draft(n.name + ', '));
        }
        if (together) globalThis.ElephantChat?.offerMaterials?.(ui,state,n.name,back);
        if (n.present && !callbacks.waiting && callbacks.magic && state.abilities?.length) {
            button('Заклинания', () => { modal.close(); callbacks.magic(n.name); });
        }
        const debts = sharedDebts(state, n);
        const memories = [...new Set([...(n.court?.moments || []).map(m => m.quote).reverse(), ...recall(n)])];
        function memory(line, returnTo) {
            if (!together) { element(main, 'p', line); return; }
            button(line, detail('Воспоминание', returnTo, () => {
                element(main, 'p', line);
                button('Напомнить', () => draft('«' + n.name + ', помнишь? ' + line + '»'));
                button('Уточнить подробности', () => act('Спрашиваю о подробностях того случая. ' + line));
            }));
        }
        const match = relevantMemory(memories, callbacks.context || '');
        if (match) { quiet('К этому разговору'); memory(match, back); }
        function history() {
            reset('История встреч', back);
            for (const row of debts) {
                if (!together) { element(main,'p',row.text); continue; }
                const verb = row.from === '@player' ? 'Возвращаюсь к своему обязательству' : 'Напоминаю о договорённости';
                button(row.text, () => act(verb + ' «' + row.text + '»'));
            }
            for (const line of memories) memory(line, history);
        }
        if (debts.length || memories.length > Number(Boolean(match))) button('Воспоминания и обещания', history);
        if (!main.childElementCount) element(main, 'p', 'Общих воспоминаний пока нет.');
    }

    function object(item, parent) {
        reset(item.name, parent);
        const fact = play.props?.find(p => p.name === item.name);
        const clue = play.tell?.toLowerCase().includes(item.quote.toLowerCase()) ? play.tell : '';
        if (clue) element(main, 'p', read(clue));
        else if (fact && fact.quote !== item.quote) element(main, 'p', read(fact.quote,fact.source));
        for (const line of item.actions) button(line, () => act(line));
        if (!item.actions.some(a => /осмотр|осматр/iu.test(a))) button('Осмотреть', () => act('Осматриваю «' + item.name + '»'));
        button('Своё действие', () => draft('«' + item.name + '» — '));
    }

    function events() {
        reset('Планы и новости', home);
        for (const row of dates) {
            const when = row.minutes === 0 ? 'Сейчас' : row.minutes < 60 ? 'Через ' + row.minutes + ' мин' : row.at.slice(8,10) + '.' + row.at.slice(5,7) + ' · ' + row.at.slice(11,16);
            quiet(when);
            if (callbacks.waiting) { element(main,'p',row.quote); continue; }
            button(row.quote, detail('Планы', events, () => {
                element(main, 'p', row.quote);
                const option = planAction(state,row);
                if (option?.destination) {
                    const place = option.destination;
                    if (callbacks.map && callbacks.visited?.(place)) {
                        button('Маршрут · ' + place, () => { modal.close(); callbacks.map(place); });
                    } else button('Узнать дорогу · ' + place, () => act('Проверяю, как добраться до места «' + place + '».'));
                }
                if (option?.until) button('Дождаться ' + option.until, () => draft(option.draft,null,true));
                button('Уточнить планы', () => act('Хочу уточнить, всё ли в силе — «' + row.quote + '».'));
            }));
        }
        for (const row of (play.news || []).slice().reverse()) {
            const shown = read(row.quote,row.source);
            if (callbacks.waiting) element(main,'p',shown);
            else button(shown, () => act('Пытаюсь узнать подробности — «' + shown + '»'));
        }
    }

    function home() {
        reset();
        sceneHeading(modal,state);
        delete modal.dataset.kind;
        modal.style.removeProperty('--play-accent');
        const choices = [];
        const add = (label, fn, type) => {
            if (!choices.some(c => c.label.toLowerCase() === label.toLowerCase())) choices.push({label,fn,type});
        };
        if (callbacks.waiting) quiet('Обновляем сцену. Можно продолжать писать.');
        if (!state.enc && !callbacks.waiting) {
            if (play.window) {
                quiet('До следующего хода');
                element(main, 'p', read(play.window.quote));
                for (const line of play.window.actions) add(line, () => act(line));
            }
            if (play.task) add(play.task.title, parent => mini(ui, play.task, callbacks.save, parent, read), 'task');
            const highlighted = callbacks.objects.find(item => play.tell?.toLowerCase().includes(item.quote.toLowerCase()));
            if (highlighted) add('Осмотреть · ' + highlighted.name, parent => object(highlighted,parent));
            else if (play.tell) add('Присмотреться', detail('Деталь', home, () => {
                element(main,'p',read(play.tell));
                button('Проверить', () => act('Присматриваюсь к детали — «' + read(play.tell) + '»'));
            }));
            for (const n of people) for (const [label,line] of approaches(n,play)) {
                if (!n.court?.pause && callbacks.topics) add(label, () => draft(line));
            }
            for (const item of callbacks.objects) if (item !== highlighted) add(item.name, parent => object(item,parent));
        }
        if (!callbacks.waiting && dates[0]?.minutes <= 30) {
            const event = dates[0];
            const action = planAction(state,event);
            if (action?.until) add('Дождаться ' + action.until + ' · ' + event.quote,
                () => draft(action.draft,null,true), 'meeting');
            else if (action?.destination && callbacks.map && callbacks.visited?.(action.destination))
                add(event.at.slice(11,16) + ' · Маршрут в «' + action.destination + '»',
                    () => { modal.close(); callbacks.map(action.destination); },'meeting');
        }
        function show(c,parent) {
            const b = button(c.label, () => c.fn(parent));
            if (c.type) b.dataset.choice = c.type;
            if (c.type === 'meeting') b.insertAdjacentHTML('afterbegin',glyph('alarm'));
        }
        choices.slice(0,3).forEach(c => show(c,home));
        function more() {
            reset('Остальные действия', home);
            choices.slice(3).forEach(c => show(c,more));
            if (recent.length) quiet('Недавно замечено');
            for (const prop of recent.slice().reverse()) button(read(prop.quote,prop.source), () => act('Проверяю, на месте ли ещё «' + prop.name + '»'));
        }
        function cast() {
            reset('Собеседники', home);
            for (const n of people) button(n.name, () => talk(n, cast));
        }
        const links = element(main, 'nav', '');
        const link = (icon, label, fn) => {
            const b = button(label,fn);
            b.insertAdjacentHTML('afterbegin',glyph(icon));
            links.append(b);
        };
        if (choices.length > 3 || recent.length) link('more','Ещё действия', more);
        if (people.length === 1) link('people',people[0].name, () => talk(people[0],home));
        else if (people.length) link('people','Собеседники', cast);
        if (callbacks.suggest && !callbacks.waiting) link('line','Варианты ответа', async () => {
            reset('Варианты ответа',home);
            const loading = quiet('Подбираем реплики…');
            const lines = await callbacks.suggest();
            if (!loading.isConnected || !modal.open) return;
            if (!callbacks.current()) { modal.close(); return; }
            loading.remove();
            if (lines.length) globalThis.ElephantGame?.markSuggestion?.('shown');
            for (const line of lines) button(line, () => {
                draft(line);
                if (!modal.open) globalThis.ElephantGame?.markSuggestion?.('picked');
            });
            if (!lines.length) element(main,'p','Нет готовых вариантов. Можно написать свою реплику.');
        });
        if (dates.length || play.news?.length) link('alarm','Планы и новости',events);
        if (callbacks.map && !callbacks.waiting) link('map','Карта', () => { modal.close(); callbacks.map(); });
        if (state.abilities?.length && !state.enc && !callbacks.waiting) link('abilities','Умения', () => { modal.close(); callbacks.magic(); });
        if (!links.childElementCount) links.remove();
        if (!main.childElementCount) element(main, 'p', 'Сейчас можно продолжить разговор или описать своё действие.');
    }
    if (person) talk(person); else home();
    return modal;
}

export function tuneSpell(title, preview, confirm, current) {
    const { main, button, modal, reset } = sheet(title, current);
    const select = () => {
        reset();
        for (const [key,label] of [['','Обычное'],['power','Усилить · +2 к броску'],['sustain','Продлить · +2 хода']]) {
            const info = preview(key);
            button(label + ' · ' + info.text, () => {
                reset('Подтвердить заклинание', select);
                const ring = element(main, 'div', info.percent + '%');
                ring.className = 'eg-play-ring';
                element(main, 'p', label + ' · ' + info.text);
                button('Применить', () => { modal.close(); confirm(key); });

            }).disabled = !info.available;
        }
    };
    select();
}
