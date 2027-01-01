import { visibleText } from '../stage/visible.js';

const impacts = new Set(['glass','strike','venom','freeze','blackout']);
export function sceneCue(notes, location, direction, transition) {
    const cut = notes.find(n => n.kind === 'time_cut' && n.minutes >= 10);
    if (cut) {
        const hours = Math.floor(cut.minutes / 60);
        const mins = cut.minutes % 60;
        const span = [hours && hours + ' ч', mins && mins + ' мин'].filter(Boolean).join(' ');
        const numeral = hours % 10;
        const unit = hours % 100 >= 11 && hours % 100 <= 14 ? 'часов' : numeral === 1 ? 'час' : numeral >= 2 && numeral <= 4 ? 'часа' : 'часов';
        return { kind:'cut', title:'Спустя ' + (mins ? span : hours + ' ' + unit), detail:[cut.time?.slice(11,16), location].filter(Boolean).join(' · ') };
    }
    if (impacts.has(direction?.impact)) return { kind:direction.impact };
    if (transition && location) return { kind:'arrival', title:location, detail:transition.slice(11,16) };
    return null;
}

export function playCue(cue) {
    if (!cue || document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches
        || document.body.matches('.et-drawer-open,.et-sheet-open,.ec-sheet-open,.eg-sheet-open')
        || document.querySelector('dialog[open],#send_textarea:focus,#chat textarea')) return;
    const chat = document.getElementById('chat');
    if (chat && chat.scrollHeight - chat.scrollTop - chat.clientHeight > chat.clientHeight) return;
    document.querySelector('.et-cue')?.remove();
    document.querySelector('.et-vision')?.remove();
    const layer = document.createElement('div');
    layer.className = 'et-cue et-cue-' + cue.kind;
    layer.setAttribute('aria-hidden', 'true');
    if (cue.title) {
        const line = document.createElement('small');
        line.textContent = cue.detail;
        layer.append(cue.title, line);
    }
    document.body.append(layer);
    function dismiss() {
        layer.remove();
        document.removeEventListener('pointerdown', dismiss, true);
        document.removeEventListener('keydown', dismiss, true);
    }
    document.addEventListener('pointerdown', dismiss, { passive:true, capture:true });
    document.addEventListener('keydown', dismiss, true);
    setTimeout(dismiss, cue.title ? 1800 : 1400);
}

export function relation(notes, name) {
    const n = notes?.find(n => n.kind === 'rel' && n.name === name);
    if (!n) return;
    if (n.trust <= -3) return ['💔','Доверие снизилось'];
    if (n.trust >= 3) return ['◇','Доверие выросло'];
    if (n.affection >= 3) return ['♥','Симпатия выросла'];
    if (n.affection <= -3) return ['♢','Симпатия снизилась'];
}

function spoken(text) {
    return [...visibleText(text).matchAll(/[«“"]([^»”"\n]{10,600})[»”"]|^\s*[—–-]\s+([^\n]{10,600})/gmu)]
        .map(m => m[1] || m[2]);
}

export function priorLines(chat, index) {
    return chat.slice(Math.max(0,index-10), index)
        .filter(m => !m.is_user && !m.is_system && !m.extra?.elephantAbilityReceipt)
        .map(m => visibleText(m.mes)).filter(t => t && !/^(?:\(\(|\(?ooc\b|вне роли)/iu.test(t))
        .flatMap(spoken).slice(-3).map(t => t.slice(-360));
}

export function evidence(pair, source, history, insight) {
    if (!(insight >= 2)) return null;
    const valid = s => typeof s === 'string' && s.trim().length >= 10 && s.length <= 120 && !/[<>\n]/.test(s);
    if (!valid(pair?.now) || !valid(pair.before) || pair.now === pair.before) return null;
    if (!spoken(source).some(line => line.includes(pair.now)) || !history.some(line => line.includes(pair.before))) return null;
    return { now:pair.now, before:pair.before };
}

// Never write decoration into the text nodes retained for restoring the original message.
export function focusWords(block, phrase, fx, clue) {
    if (!phrase || !block) return;
    const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
    for (let node; (node = walker.nextNode());) {
        if (node.parentElement.closest('button,a,pre,code,script,style,textarea,.et-speaker,[aria-hidden=true]')) continue;
        let i = node.data.indexOf(phrase);
        if (!clue) {
            // “стой” in “простой” is not the spoken “стой” later on.
            const letter = /[\p{Script=Latin}\p{Script=Cyrillic}\p{M}]/u;
            while (i >= 0 && ((letter.test(phrase[0]) && letter.test(node.data[i - 1] || ''))
                || (letter.test(phrase.at(-1)) && letter.test(node.data[i + phrase.length] || '')))) {
                i = node.data.indexOf(phrase, i + 1);
            }
        }
        if (i < 0) continue;
        const mark = document.createElement(clue ? 'button' : 'span');
        mark.className = 'et-focus';
        mark.dataset.voice = fx;
        mark.textContent = phrase;
        if (!clue && block.closest('.et-sample-scene') === null && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
            mark.tabIndex = 0;
            mark.setAttribute('role','button');
            mark.title = 'Повторить эффект';
        }
        if (clue) {
            mark.type = 'button';
            mark.setAttribute('aria-label', 'Сравнить с прежними словами · ' + phrase);
            mark.onclick = e => {
                e.stopPropagation();
                const dialog = document.createElement('dialog');
                dialog.className = 'et-object-sheet';
                const title = document.createElement('strong');
                title.textContent = 'Чутьё · Сравнить слова';
                const close = document.createElement('button');
                close.textContent = 'Закрыть';
                close.onclick = () => dialog.close();
                dialog.onclose = () => dialog.remove();
                dialog.append(title, 'Ранее — «' + clue.before + '»', document.createElement('hr'), 'Сейчас — «' + phrase + '»', close);
                const discuss = globalThis.ElephantChat?.discussion?.(clue,phrase);
                if (discuss) {
                    const action = document.createElement('button');
                    action.textContent = 'Обсудить…';
                    action.onclick = () => { dialog.close(); discuss(); };
                    close.before(action);
                }
                document.body.append(dialog);
                dialog.showModal();
            };
        }
        const target = node.splitText(i);
        target.splitText(phrase.length);
        target.replaceWith(mark);
        return mark;
    }
}

export function shownQuote(m, quote) {
    const lines = value => visibleText(value).split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    const original = lines(m.mes);
    const translated = lines(m.extra?.display_text || m.mes);
    const index = original.findIndex(s => s.includes(quote));
    if (index < 0 || original.length !== translated.length || original.some((s,i) => i !== index && s.includes(quote))) return '';
    if (translated[index].includes(quote)) return quote;
    const speech = [...translated[index].matchAll(/[«“"]([^»”"]{8,160})[»”"]/gu)];
    return speech.length === 1 ? speech[0][1] : '';
}
