import { ctx } from '../stage/helper.js';
import { watchMessages } from './background.js';
import { canPresent, compareLine, materials, observable, pinQuote, publicPair, readable, savedQuote, showLine } from './direct.js';
import { sceneSheet } from '../game/interaction-ui.js';

function add(parent, tag, text = '') {
    const el = document.createElement(tag);
    el.textContent = text;
    parent.append(el);
    return el;
}

const active = () => {
    const game = globalThis.ElephantGame;
    if (game?.isActive?.() && !document.body.matches('.et-generating,.em-tr-veil')) return game.currentState();
    return null;
};

function choices(state, source = '') {
    const c = ctx();
    return materials(state, {
        source, scenes:c.chat.slice(-16).map(readable),
        objects:c.extensionSettings.elephant_stage?.sceneObjects !== false,
    });
}

function available(row) {
    const state = active();
    if (!state || !choices(state).some(r => r.line === row.line && r.type === row.type)) return null;
    return state;
}

export function bindSpeakers(chatEl) {
    const interact = e => {
        const speaker = e.target.closest('.et-speaker[role=button][data-name]');
        if (!speaker || (e.type === 'keydown' && (e.repeat || !['Enter',' '].includes(e.key)))) return;
        const state = active();
        const game = globalThis.ElephantGame;
        const npc = state && game.engine.resolveNpc(state,speaker.dataset.name);
        if (!npc) return;
        e.preventDefault();
        e.stopPropagation();
        if (npc.present) game.playMenu(npc.name);
        else game.openCard(npc.name);
    };
    chatEl.addEventListener('click',interact);
    chatEl.addEventListener('keydown',interact);
}

// Checked on demand, including both originals and their displayed translations.
export function discussion(clue,now) {
    const state = active();
    const allowed = s => publicPair(s,clue,now,ctx().extensionSettings.elephant_stage);
    if (!allowed(state)) return;
    const anchored = watchMessages(ctx,[clue.message,clue.earlier],{atEnd:true});
    const current = () => anchored() && allowed(active());
    const comparison = compareLine(clue.before,now);
    if (!comparison || !current()) return;
    return () => {
        if (!current()) return;
        const {main,button,draft} = sceneSheet('Сравнить слова',current);
        add(main,'p','«' + clue.before + '»').className = 'eg-play-clue';
        add(main,'p','«' + now + '»').className = 'eg-play-clue';
        button('Сопоставить в черновике',() => draft(comparison));
        const people = state.enc ? [] : Object.values(state.npcs).filter(n => n.present);
        if (people.length) add(main,'small','Обсудить с персонажем');
        for (const n of people) button(n.name,() => {
            if (canPresent(active(),n.name)) draft('«' + n.name + ', как это сочетается?» *Сравниваю две фразы — «' + clue.before + '» и «' + now + '».*');
        });
    };
}

export function canInspect(message,text) {
    const state = active();
    return state && observable(state,message,text);
}

// A bookmark survives subsequent turns, but never an edit, swipe, change
// of translation, or switch to another chat.
export function inspectQuote(message, text) {
    const state = active();
    const quote = state && observable(state,message,text);
    if (!quote) return;
    const translated = message.extra?.display_text;
    const anchored = watchMessages(ctx,[message]);
    const saved = () => anchored() && message.extra?.display_text === translated;
    const branch = watchMessages(ctx,[ctx().chat.at(-1)],{atEnd:true});
    const current = () => {
        const now = active();
        return now && branch() && saved() && !!observable(now,message,quote);
    };
    const {main,modal,button,reset,draft} = sceneSheet('Деталь',current);
    const rows = choices(state,quote);
    const people = state.enc ? [] : Object.values(state.npcs).filter(n => n.present);
    function home() {
        reset('Деталь');
        add(main,'p',quote).className = 'eg-play-clue';
        if (rows.length) button('Сопоставить с…', () => {
            reset('Сопоставить с…',home);
            add(main,'p',quote).className = 'eg-play-clue';
            list(main,rows,row => button(row.line,() => {
                const line = available(row) && compareLine(quote,row.line);
                if (line) draft(line);
                else modal.close();
            }));
        });
        if (people.length) button('Предъявить…', () => {
            reset('Предъявить кому?',home);
            for (const n of people) button(n.name,() => {
                const line = showLine(active(),n.name,{type:'detail',line:quote});
                if (line) draft(line);
                else modal.close();
            });
        });
        button(savedQuote() === quote ? 'Снять отметку' : 'Отложить для сравнения', () => {
            pinQuote(savedQuote() === quote ? '' : quote,saved);
            modal.close();
        });
        if (!rows.length) add(main,'small','Отложи деталь и удержи другую фразу, чтобы сопоставить их.');
    }
    home();
}

function list(main,rows,render) {
    for (const [type,title] of [['saved','Отложено'],['item','Из сумки'],['detail','Замечено в сцене']]) {
        const group = rows.filter(row => row.type === type);
        if (!group.length) continue;
        add(main,'small',title);
        for (const row of group) render(row);
    }
}

// Only the grip captures touch. Scrolling the list and tapping an ordinary row
// work normally. Dropping outside a target never produces a draft.
function draggable(el,targets,submit) {
    const grip = add(el,'span','⠿');
    grip.className = 'ec-grip-item';
    grip.setAttribute('aria-hidden','true');
    let start, moved, over;
    function point(e) {
        const hit = document.elementFromPoint(e.clientX,e.clientY)?.closest('button');
        over?.classList.remove('ec-over');
        over = targets.contains(hit) ? hit : null;
        over?.classList.add('ec-over');
    }
    function clear() {
        start = null;
        el.classList.remove('ec-moving');
        over?.classList.remove('ec-over');
        over = null;
    }
    grip.onpointerdown = e => {
        if (!e.isPrimary || e.button !== 0) return;
        grip.setPointerCapture(e.pointerId);
        start = e;
        moved = false;
    };
    grip.onpointermove = e => {
        if (start?.pointerId !== e.pointerId) return;
        if (!moved && Math.hypot(e.clientX-start.clientX,e.clientY-start.clientY) < 8) return;
        moved = true;
        el.classList.add('ec-moving');
        point(e);
    };
    grip.onpointerup = e => {
        if (start?.pointerId !== e.pointerId) return;
        if (moved) point(e);
        const target = over;
        clear();
        if (target) submit(target.textContent);
    };
    grip.onpointercancel = grip.onlostpointercapture = clear;
    grip.onclick = e => { if (moved) e.stopPropagation(); };
}

// The list and drag targets live only inside the existing, explicitly opened
// conversation sheet. A tap uses the selected person, a drop chooses another.
export function offerMaterials(ui,state,person,back) {
    const {main,modal,button,reset,draft} = ui;
    const rows = choices(state);
    if (!rows.length) return;
    const people = Object.values(state.npcs).filter(n => n.present);
    button('Показать…',() => {
        let recipient = person;
        reset('Что показать?',back);
        const targets = add(main,'div');
        targets.className = 'ec-recipients';
        targets.style.top = modal.querySelector('header').offsetHeight + 'px';
        for (const n of people) {
            const choice = button(n.name,() => {
                recipient = n.name;
                for (const chip of targets.children) chip.setAttribute('aria-pressed',String(chip === choice));
            });
            choice.setAttribute('aria-pressed',String(n.name === person));
            targets.append(choice);
        }
        if (people.length > 1) add(main,'small','Нажми на вещь или перетащи за ⠿ к имени.');
        list(main,rows,row => {
            const submit = name => {
                const now = available(row);
                const line = now && showLine(now,name,row);
                if (line) draft(line);
                else modal.close();
            };
            const el = button(row.line, () => submit(recipient));
            el.className = 'ec-material';
            draggable(el,targets,submit);
        });
        if (people[0]?.name !== person) {
            const selected = targets.querySelector('[aria-pressed=true]');
            if (selected) targets.scrollLeft = selected.offsetLeft - targets.offsetLeft;
        }
    });
}
