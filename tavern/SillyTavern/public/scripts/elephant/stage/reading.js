// Reclaim the space occupied by the toolbars after a quiet pause. Keep the
// paragraph under the reader's eyes in place, including when reading history.
function layout(chat, reading) {
    if (document.body.classList.contains('et-reading') === reading) return;
    const top = chat.getBoundingClientRect().top;
    const scroll = chat.scrollTop;
    const atEnd = chat.scrollHeight - scroll - chat.clientHeight < 4;
    const last = chat.lastElementChild;
    document.body.classList.toggle('et-reading', reading);
    const target = atEnd ? chat.scrollHeight : scroll <= 1 ? 0 : scroll + chat.getBoundingClientRect().top - top;
    chat.scrollTop = target;
    // On Android, SillyTavern's auto-sizing composer also adjusts the scroll
    // position in a ResizeObserver. Finish this one layout pass after it runs.
    if (!atEnd && typeof ResizeObserver === 'function') {
        const observer = new ResizeObserver(() => {
            observer.disconnect();
            if (chat.lastElementChild === last && document.body.classList.contains('et-reading') === reading) chat.scrollTop = target;
        });
        observer.observe(chat);
    }
}

// Neither browsing the story nor touching a choice should open another panel.
// Leave the original pointer and keyboard events to the chat and game.
export function installReadingMode() {
    const chat = document.getElementById('chat');
    const form = document.getElementById('form_sheld');
    if (!chat || !form) return;
    const body = document.body;
    const paused = '.et-generating,.em-tr-veil,.et-drawer-open,.et-sheet-open,.eg-sheet-open,.ec-sheet-open';
    const controls = 'dialog[open],#ec-quick:not([hidden]),#eg-enc.eg-show,#chat textarea,#form_sheld.isExecutingCommandsFromChatInput';
    let idle, transition;
    let pressed = false;
    const listeners = new AbortController();
    const listen = (target, type, callback) => target.addEventListener(type, callback, {
        signal:listeners.signal, passive:true, capture:true,
    });

    function blocked() {
        const active = document.activeElement;
        return pressed || document.hidden || body.matches(paused) || !chat.querySelector('.mes:not([is_system="true"])')
            || document.querySelector(controls) || document.getElementById('send_textarea')?.value
            || active?.matches('input,textarea,select,:focus-visible') || active?.isContentEditable
            || window.getSelection()?.isCollapsed === false;
    }

    function hide() {
        if (blocked()) return;
        body.classList.add('et-reading-fade');
        transition = setTimeout(() => {
            if (!blocked()) layout(chat, true);
            body.classList.remove('et-reading-fade');
        }, 190);
    }
    function cancel() {
        clearTimeout(idle);
        clearTimeout(transition);
        if (body.classList.contains('et-reading-fade')) body.classList.remove('et-reading-fade');
    }
    function arm() {
        cancel();
        if (!document.hidden && !pressed && !body.matches(paused + ',.et-reading')) idle = setTimeout(hide, 8000);
    }
    function wake() {
        const reading = body.matches('.et-reading,.et-reading-fade');
        layout(chat, false);
        arm();
        return reading;
    }

    // A vertical scroll can cancel a touch. Do not collapse the viewport in
    // the middle of the gesture. A click wakes the UI *after* hit testing.
    listen(document, 'pointerdown', () => { pressed = true; cancel(); });
    for (const type of ['pointerup', 'pointercancel']) listen(document, type, () => { pressed = false; arm(); });
    for (const type of ['click','keydown','input','visibilitychange']) listen(document, type, wake);
    listen(document, 'focusin', e => {
        if (!chat.contains(e.target) || e.target.matches('textarea,input,select,:focus-visible')) wake();
    });
    listen(document, 'focusout', arm);
    listen(document, 'selectionchange', arm);
    listen(chat, 'scroll', arm);
    listen(window, 'blur', () => { pressed = false; wake(); });
    // A new generation, combat, manual edit, or menu can start without a tap.
    const observer = new MutationObserver(() => {
        if (body.matches(paused) || form.querySelector('#eg-enc.eg-show,#ec-quick:not([hidden])')) wake();
        else if (!body.matches('.et-reading,.et-reading-fade')) arm();
    });
    observer.observe(body, {attributes:true, attributeFilter:['class']});
    observer.observe(form, {subtree:true, attributes:true, attributeFilter:['class','hidden']});
    arm();
    return {
        wake,
        dispose() {
            listeners.abort();
            observer.disconnect();
            cancel();
            layout(chat, false);
        },
    };
}
