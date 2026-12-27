import { approaches, calendar, games, recall, resolveTask, sharedDebts } from './interaction.js';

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
    element(head, 'strong', title);
    element(head, 'button', '×', () => modal.close()).setAttribute('aria-label', 'Закрыть');
    const main = element(modal, 'section', '');
    modal.onclose = () => modal.remove();
    modal.showModal();
    const button = (label, fn) => element(main, 'button', label, () => {
        if (!current()) { modal.close(); return; }
        fn();
    });
    function draft(line, commit) {
        const input = document.getElementById('send_textarea');
        if (!current() || !input || input.disabled) return;
        if (input.value.trim() && commit) {
            const warning = main.querySelector('[role="alert"]') || element(main, 'small', 'Сначала отправь или очисти черновик.');
            warning.setAttribute('role', 'alert');
            warning.scrollIntoView({ block:'nearest' });
            return;
        }
        if (commit && !commit()) { modal.close(); return; }
        modal.close();
        input.value += (input.value.trim() ? '\n' : '') + line;
        input.dispatchEvent(new Event('input', { bubbles:true }));
        input.focus();
    }
    const reset = () => { main.replaceChildren(); modal.scrollTop = 0; };
    return { main, modal, reset, button, draft };
}

function mini(ui, task, save, back) {
    const { main, modal, reset, button, draft } = ui;
    const { steps, kind, title } = task;
    modal.dataset.kind = kind;
    modal.style.setProperty('--play-accent', task.accent);
    reset();
    element(main, 'small', games[kind]);
    element(main, 'h3', title);
    element(main, 'p', task.quote);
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
        element(main, 'small', {terminal:'Запомни сигнал и повтори код.',ritual:'Запомни, в каком порядке соединить руны.',mix:'Запомни рецепт и добавь ингредиенты по порядку.'}[kind]);
        button('Начать', () => {
            reset();
            element(main, 'small', games[kind]);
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
            for (const index of shuffled) {
                const key = button(steps[index], () => {
                    key.disabled = true;
                    order.push(index);
                    progress.value = order.length;
                    display.textContent = order.map(i => steps[i]).join(' → ');
                    if (order.length !== steps.length) return;
                    const result = resolveTask(task, order);
                    button('Подтвердить ход', () => draft(result.draft, () => save(order)));
                });
                controls.append(key);
            }
            button('Отменить', back);
        });
    } else if (kind === 'bargain') {
        element(main, 'small', 'Выбери аргумент');
        steps.forEach(move => button(move, () => {
            reset();
            element(main, 'p', move);
            element(main, 'small', 'Что предложить взамен?');
            (task.offers || []).forEach(offer => {
                button(offer, () => draft('*' + title + '. Мой довод — ' + move + '. В обмен предлагаю ' + offer + '.*'));
            });
            button('Своё предложение', () => draft('Мой довод — «' + move + '». В обмен предлагаю '));
            button('Без уступки', () => draft('*' + title + '. Предлагаю обсудить ' + move + '.*'));
            button('Назад', back);
        }));
    } else if (kind === 'cards') {
        element(main, 'small', 'Старшая карта выигрывает. Карты откроются при отправке хода.');
        const hand = element(main, 'div', '');
        hand.className = 'eg-play-hand';
        steps.forEach((move, i) => {
            const card = button(move, () => {
                reset();
                element(main, 'p', move);
                element(main, 'small', 'Уровень риска для истории. Монеты не списываются.');
                ['Осторожно','Обычный риск','Ва-банк'].forEach((label,risk) => button(label, () => {
                    const order = [i,risk];
                    draft(resolveTask(task, order).draft, () => save(order));
                }));
                button('Пас', () => draft('*Пасую.*'));
                button('Назад', back);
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
                reset();
                element(main,'small',games[kind]);
                element(main,'h3',part);
                if (task.excerpts?.[i]) element(main,'p',task.excerpts[i]).className = 'eg-play-clue';
                button(kind === 'chat' ? 'Прочитать' : 'Изучить', () => draft('*' + verb + ' — ' + part + '.*'));
                if (kind === 'chat') button('Ответить', () => draft('*Отвечаю в переписке «' + part + '».* '));
                else button('Проверить, нет ли следов', () => draft('*Ищу следы — ' + part + '.*'));
                button('Назад', () => mini(ui, task, save, back));
            });
            grid.append(choice);
        });
    }
    button('← В сцену', back);
}

export function openPlay(state, callbacks, person) {
    const ui = sheet(person?.name || 'В сцене', callbacks.current);
    const { main, reset, button, draft, modal } = ui;
    const play = state.play || {};
    const act = action => draft(action.startsWith('«') ? action : '*' + action + '*');
    function talk(n) {
        reset();
        element(main, 'small', n.name + (n.court?.pause ? ' · просит дать время' : n.court?.mutual ? ' · взаимный интерес' : ' · разговор'));
        const together = n.present && !state.enc;
        if (n.court?.concern) element(main, 'p', '«' + n.court.concern + '»');
        if (together) {
            for (const row of sharedDebts(state, n)) {
                const verb = row.from === '@player' ? 'Возвращаюсь к своему обязательству' : 'Напоминаю о договорённости';
                button((row.kind === 'debt' ? 'Долг' : 'Обещание') + ' · ' + row.text, () => act(verb + ' — «' + row.text + '»'));
            }
            for (const [label,line] of approaches(n)) button(label, () => act(line));
        }
        const memories = [...new Set([...(n.court?.moments || []).map(m => m.quote).reverse(), ...recall(n)])];
        if (memories.length) element(main, 'small', 'Вспомнить вместе');
        for (const memory of memories) {
            if (!together) { element(main, 'p', memory); continue; }
            button(memory, () => {
                reset();
                element(main, 'p', memory);
                for (const verb of ['Напоминаю','Спрашиваю о несоответствии','Предлагаю вернуться к разговору']) {
                    button(verb, () => act(verb + ' — ' + n.name + ', помнишь? «' + memory + '»'));
                }
                button('Назад', () => talk(n));
            });
        }
        if (!person) button('← В сцену', home);
    }
    function home() {
        reset();
        delete modal.dataset.kind;
        modal.style.removeProperty('--play-accent');
        if (play.window && !state.enc) {
            element(main, 'small', '⚡ До следующего хода');
            element(main, 'p', play.window.quote);
            play.window.actions.forEach(line => button(line, () => act(line)));
        }
        if (play.tell && !state.enc) button('◎ Присмотреться · ' + play.tell, () => act('Присматриваюсь к детали — «' + play.tell + '»'));
        if (play.task && !state.enc) button(games[play.task.kind] + ' · ' + play.task.title, () => mini(ui, play.task, callbacks.save, home));
        if (!state.enc) for (const item of callbacks.objects) {
            button('◇ ' + item.name, () => {
                reset();
                element(main, 'p', play.props?.find(p => p.name === item.name)?.quote || item.quote);
                item.actions.forEach(a => button(a, () => act(a)));
                button('Осмотреть', () => act('Осматриваю «' + item.name + '»'));
                button('Своё действие', () => draft('«' + item.name + '» — '));
                button('Назад', home);
            });
        }
        if (!state.enc && callbacks.rememberObjects) {
            const recent = (play.props || []).filter(p => !callbacks.objects.some(item => item.name === p.name));
            if (recent.length) button('Недавно замечено · ' + recent.length, () => {
                reset();
                element(main, 'small', 'В этом месте');
                for (const prop of recent.slice().reverse()) {
                    element(main, 'p', prop.quote);
                    button('Проверить · ' + prop.name, () => act('Проверяю, на месте ли ещё «' + prop.name + '»'));
                }
                button('← В сцену', home);
            });
        }
        const people = Object.values(state.npcs).filter(n => n.present);
        if (!state.enc) {
            element(main, 'small', 'Разговор и воспоминания');
            for (const n of people) button(n.name, () => talk(n));
            if (!people.length) element(main, 'p', 'Сейчас рядом никого нет.');
            button('✦ Подготовить заклинание', () => { modal.close(); callbacks.magic(); });
        }
        const dates = calendar(state);
        if (dates.length) element(main, 'small', 'Ближайшие планы');
        for (const row of dates) {
            const when = row.minutes === 0 ? 'сейчас' : row.minutes < 60 ? 'через ' + row.minutes + ' мин' : row.at.slice(8,10) + '.' + row.at.slice(5,7) + ' · ' + row.at.slice(11,16);
            button(when + ' · ' + row.quote, () => {
                reset();
                element(main, 'p', row.quote + ' · ' + when);
                if (row.place) button('В путь · ' + row.place, () => act('Проверяю, успею ли добраться до места «' + row.place + '», и ищу дорогу.'));
                button('Уточнить планы', () => act('Хочу уточнить, всё ли в силе — «' + row.quote + '».'));
                button('← В сцену', home);
            });
        }
        if (play.news?.length) {
            element(main, 'small', 'Известные события');
            for (const row of play.news.slice().reverse()) button(row.quote, () => act('Пытаюсь узнать подробности — «' + row.quote + '»'));
        }
        if (callbacks.map) button('Открыть карту', () => { modal.close(); callbacks.map(); });
    }
    if (person) talk(person); else home();
}

export function tuneSpell(title, preview, confirm, current) {
    const { main, button, modal, reset } = sheet(title, current);
    const select = () => {
        reset();
        element(main, 'small', 'I · Настройка заклинания');
        for (const [key,label] of [['','Обычное'],['power','Усилить · +2 к броску'],['sustain','Продлить · +2 хода']]) {
            const info = preview(key);
            button(label + ' · ' + info.text, () => {
                reset();
                element(main, 'small', 'II · Закрепление');
                const ring = element(main, 'div', info.percent + '%');
                ring.className = 'eg-play-ring';
                element(main, 'p', label + ' · ' + info.text);
                button('Применить', () => { modal.close(); confirm(key); });
                button('Изменить', select);
            }).disabled = !info.available;
        }
    };
    select();
}
