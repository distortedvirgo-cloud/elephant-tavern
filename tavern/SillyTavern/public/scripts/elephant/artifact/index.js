import { ctx } from '../stage/helper.js';
import {
    ARTIFACT_UPDATED, acceptArtifact, deferArtifact, getArtifactState, initArtifactStore,
    proposeArtifact, proposeReplacement, reconcileArtifact, revertArtifact, setArtifactPage,
} from './store.js';
import { createArtifactInteraction } from './interaction.js';
import { displayItem, requestItemTranslation } from './translation.js';

const SURPRISE = 'Choose a different item the player can directly use right now, if one exists.';
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

let dialog;
let openedChat;
let artifactHost;
let interaction;
let renderedItem;
let renderedProposal;
let returnFocus;
let revising = false;
let replacing = false;
let revision = '';
let ready = false;
let chatVersion = 0;
let autoTimer;
let revealTimer;
let showingDescription = false;
const seenOffers = new WeakSet();

// The helper can finish while the player is writing or using another sheet.
// Only an explicit open may move focus into the item or start its reveal.
function markReady(state) {
    const fresh = state.status === 'proposed' && state.proposal && !seenOffers.has(state.proposal);
    document.getElementById('ec-quick-btn')?.toggleAttribute('data-ea-ready', Boolean(fresh));
}

function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
}

function button(action, label, className = '') {
    const node = element('button', className, label);
    node.type = 'button';
    node.dataset.artifactAction = action;
    return node;
}

export function canOpenArtifact() {
    const c = ctx();
    return Boolean(c.getCurrentChatId?.()
        && (c.groupId || c.characterId != null)
        && c.chat?.some(message => !message.is_system && !message.is_user && message.mes?.trim()));
}

function ensureDialog() {
    if (dialog) return;
    dialog = element('dialog', 'ea-dialog');
    dialog.id = 'ea-dialog';
    dialog.setAttribute('aria-labelledby', 'ea-title');
    dialog.addEventListener('cancel', event => {
        event.preventDefault();
        if (!finishReveal()) closeArtifact();
    });
    dialog.addEventListener('click', handleClick);
    dialog.addEventListener('input', event => {
        if (event.target.id === 'ea-revision') revision = event.target.value;
    });
    dialog.addEventListener('submit', event => {
        event.preventDefault();
        if (revision.trim()) void (replacing ? proposeReplacement(revision) : proposeArtifact(revision));
    });
    document.body.append(dialog);
}

function showDialog() {
    ensureDialog();
    if (dialog.open) return;
    const c = ctx();
    openedChat = { metadata: c.chatMetadata, id: c.getCurrentChatId?.() };
    returnFocus = document.activeElement;
    dialog.showModal();
}

function closeArtifact(restoreFocus = true) {
    if (!dialog?.open) return false;
    clearTimeout(revealTimer);
    revealTimer = undefined;
    interaction?.close();
    renderedItem = undefined;
    showingDescription = false;
    replacing = false;
    renderedProposal = undefined;
    revising = false;
    revision = '';
    dialog.close();
    dialog.replaceChildren();
    if (restoreFocus) {
        const target = returnFocus?.isConnected && returnFocus !== document.body
            ? returnFocus : document.getElementById('ec-quick-btn');
        target?.focus({ preventScroll: true });
    }
    returnFocus = undefined;
    openedChat = undefined;
    return true;
}

function render(state = getArtifactState()) {
    if (!dialog?.open || revealTimer) return;
    // Store reconciliation can precede the CHAT_CHANGED listener below.
    const c = ctx();
    if (openedChat.metadata !== c.chatMetadata || openedChat.id !== c.getCurrentChatId?.()) {
        closeArtifact(false);
        return;
    }
    const source = replacing ? state.proposal : state.active || state.proposal;
    if (source && source === state.proposal) {
        seenOffers.add(source);
        markReady(state);
    }
    requestItemTranslation(source, render);
    const item = displayItem(source);
    if (state.active && !replacing && item.id === renderedItem?.id && item.pageId === renderedItem.pageId
        && item.available === renderedItem.available
        && (item.pages === renderedItem.pages || interaction?.isThreadOpen())
        && Boolean(state.proposal) === Boolean(renderedItem.proposal)) return;
    const previousAction = dialog.contains(document.activeElement)
        ? document.activeElement.dataset.artifactAction : undefined;
    const editor = document.activeElement?.id === 'ea-revision' ? document.activeElement : null;
    const selection = editor && [editor.selectionStart, editor.selectionEnd, editor.selectionDirection];
    const panel = element('section', 'ea-panel');
    const close = button('close', '×', 'ea-close');
    close.setAttribute('aria-label', 'Закрыть');
    panel.append(close);
    const heading = element('h2', 'ea-title', item?.title || (replacing ? 'Заменить предмет' : 'Артефакт'));
    heading.id = 'ea-title';
    heading.tabIndex = -1;
    if (state.active && !replacing) {
        panel.classList.add('ea-panel-item');
        panel.append(heading);
        if (item.description) {
            const info = button('description', showingDescription ? '‹' : 'ⓘ', 'ea-info');
            info.setAttribute('aria-label', showingDescription ? 'Вернуться к предмету' : 'Описание предмета');
            info.setAttribute('aria-expanded', String(showingDescription));
            panel.append(info);
        }
        const replacement = button('replace', state.proposal ? 'Посмотреть замену' : 'Заменить предмет', 'ea-replace');
        if (showingDescription || item.available === false) {
            if (showingDescription) {
                panel.append(element('p', 'ea-description ea-item-description', item.description));
                if (item.utility) panel.append(element('p', 'ea-utility', item.utility));
            }
            if (item.available === false) panel.append(element('p', 'ea-status', 'Сейчас предмет у вас не находится.'));
            panel.append(replacement);
            dialog.replaceChildren(panel);
            renderedItem = { ...item, proposal: state.proposal };
            heading.focus({ preventScroll: true });
            return;
        }
        artifactHost ??= element('div', 'ea-artifact');
        artifactHost.id = 'ea-artifact';
        panel.append(artifactHost, replacement);
        dialog.replaceChildren(panel);
        interaction ??= createArtifactInteraction({ host: artifactHost, onPageChange: setArtifactPage, onThreadBack: render });
        renderedItem = { ...item, proposal: state.proposal };
        interaction.render(item, { itemId: item.id, canonicalTitle: source.title, onClose: closeArtifact });
        heading.focus({ preventScroll: true });
        return;
    }

    if (item && item.id !== renderedProposal) {
        revising = false;
        revision = '';
    }
    renderedProposal = item?.id;
    const busy = state.status === 'generating';
    if (revising) {
        heading.textContent = replacing ? 'Заменить предмет' : 'Указать предмет';
        panel.classList.add('ea-panel-edit');
    } else if (item) {
        const seal = element('div', 'ea-seal');
        seal.setAttribute('aria-hidden', 'true');
        seal.append(element('i', 'fa-solid fa-gem'));
        panel.append(seal);
    } else heading.textContent = 'Сюжетный предмет';
    panel.append(heading);
    if (!revising && item?.description) panel.append(element('p', 'ea-description', item.description));
    if (!revising && item?.utility) panel.append(element('p', 'ea-utility', item.utility));
    if (item && state.proof?.quote && !revising) {
        const proof = element('details', 'ea-proof');
        proof.append(element('summary', '', state.proof.inventory ? 'В инвентаре игрока' : 'Откуда предмет у игрока'),
            element('p', '', state.proof.quote));
        panel.append(proof);
    }
    const status = element('p', 'ea-status');
    status.setAttribute('role', 'status');
    if (busy) status.textContent = 'Ищу предмет в сцене. Можно закрыть окно.';
    else if (state.updating) status.textContent = 'Обновляю предмет по событиям сцены…';
    else if (!state.canAccept) status.textContent = 'Дождитесь ответа в чате.';
    else if (!state.helperAvailable && (!item || revising)) status.textContent = 'Для поиска подключите служебную модель в «Сцена и оформление».';
    else if (state.error) status.textContent = state.error;
    else if (state.status === 'unavailable' && !revising) status.textContent = 'Сейчас у вас нет подходящего предмета.';
    else if (!item && !revising) status.textContent = 'Можно найти предмет, который уже доступен вашему герою.';
    if (status.textContent) panel.append(status);

    const actions = element('div', 'ea-actions');
    if (busy) {
        actions.append(button('close', 'Вернуться в чат'));
    } else if (item) {
        const keep = button('keep', replacing ? 'Подтвердить замену' : 'Оставить', 'ea-primary');
        const change = button('change', 'Изменить');
        const later = replacing ? button('current', 'К текущему предмету') : button('later', 'Позже');
        keep.disabled = !state.canAccept;
        change.disabled = !state.canAccept || !state.helperAvailable;
        change.setAttribute('aria-expanded', String(revising));
        actions.append(keep, change, later);
        if (state.canRevert) {
            const revert = button('revert', 'Вернуть прежний вариант');
            revert.disabled = !state.canAccept;
            actions.append(revert);
        }
    } else if (replacing) {
        actions.append(button('current', 'К текущему предмету'));
    } else {
        const create = state.error || state.status === 'error'
            ? button('retry', 'Повторить', 'ea-primary') : button('create', 'Проверить сцену', 'ea-primary');
        create.disabled = !state.canAccept;
        if (state.helperAvailable) {
            actions.append(create);
            const hint = button('change', 'Указать предмет');
            hint.setAttribute('aria-expanded', String(revising));
            actions.append(hint);
        }
    }
    if ((!revising || busy) && actions.childElementCount) panel.append(actions);
    let input;
    if (revising && !busy) {
        const form = element('form', 'ea-change');
        const label = element('label', '', 'Опишите предмет, который сейчас у вашего героя.');
        label.htmlFor = 'ea-revision';
        input = element('textarea', 'ea-revision');
        input.id = 'ea-revision';
        input.rows = 2;
        input.maxLength = 500;
        input.required = true;
        input.value = revision;
        const submit = button('revise', 'Проверить и предложить', 'ea-primary');
        submit.type = 'submit';
        submit.disabled = !state.canAccept || !state.helperAvailable;
        const surprise = button('surprise', 'Другой доступный');
        surprise.disabled = submit.disabled;
        const choices = element('div', 'ea-actions');
        choices.append(submit);
        if (item && !replacing) choices.append(surprise);
        choices.append(button(replacing && !item ? 'current' : 'change', 'Отмена'));
        form.append(label, input, choices);
        panel.append(form);
    }
    dialog.replaceChildren(panel);
    const nextFocus = (selection && input)
        || (previousAction && dialog.querySelector(`[data-artifact-action="${previousAction}"]:enabled`))
        || heading;
    nextFocus.focus({ preventScroll: true });
    if (selection && input) input.setSelectionRange(...selection);
}

function handleClick(event) {
    if (event.target === dialog) {
        if (!finishReveal()) closeArtifact();
        return;
    }
    const action = event.target.closest('[data-artifact-action]')?.dataset.artifactAction;
    switch (action) {
        case 'skip': finishReveal(); break;
        case 'close': closeArtifact(); break;
        case 'replace':
            interaction?.close();
            renderedItem = undefined;
            renderedProposal = undefined;
            replacing = true;
            revising = !getArtifactState().proposal;
            revision = '';
            render();
            document.getElementById('ea-revision')?.focus();
            break;
        case 'current':
            replacing = false;
            revising = false;
            revision = '';
            renderedItem = undefined;
            renderedProposal = undefined;
            render();
            dialog.querySelector('.ea-replace')?.focus({ preventScroll: true });
            break;
        case 'description':
            showingDescription = !showingDescription;
            interaction?.close();
            renderedItem = undefined;
            render();
            dialog.querySelector('.ea-info')?.focus({ preventScroll: true });
            break;
        case 'keep': {
            const proposal = getArtifactState().proposal;
            if (!proposal) break;
            // The snapshot is committed before the async save. Never let a late save
            // close a dialog the player has since opened in another chat.
            void acceptArtifact();
            if (getArtifactState().active?.id === proposal.id) closeArtifact();
            break;
        }
        case 'later': void deferArtifact(); closeArtifact(); break;
        case 'revert': void revertArtifact(); break;
        case 'change':
            revising = !revising;
            render();
            if (revising) document.getElementById('ea-revision')?.focus();
            break;
        case 'surprise': void proposeArtifact(SURPRISE); break;
        case 'create':
        case 'retry':
            render();
            if (getArtifactState().helperAvailable) void proposeArtifact();
            break;
    }
}

function finishReveal() {
    if (!revealTimer) return false;
    clearTimeout(revealTimer);
    revealTimer = undefined;
    render();
    return true;
}

function reveal() {
    const trigger = document.getElementById('ec-quick-btn')?.getBoundingClientRect();
    showDialog();
    if (!trigger?.width || reducedMotion.matches) {
        render();
        return;
    }
    const intro = element('section', 'ea-reveal');
    intro.id = 'ea-reveal';
    const title = element('h2', 'ea-reveal-title', 'Новый артефакт');
    title.id = 'ea-title';
    const glow = element('div', 'ea-reveal-glow');
    const gem = element('i', 'fa-solid fa-gem ea-reveal-gem');
    gem.setAttribute('aria-hidden', 'true');
    glow.append(gem);
    const skip = button('skip', 'Пропустить', 'ea-skip');
    skip.id = 'ea-skip';
    intro.append(glow, title, skip);
    dialog.replaceChildren(intro);
    const bounds = glow.getBoundingClientRect();
    glow.style.setProperty('--ea-from-x', `${trigger.left + trigger.width / 2 - bounds.left - bounds.width / 2}px`);
    glow.style.setProperty('--ea-from-y', `${trigger.top + trigger.height / 2 - bounds.top - bounds.height / 2}px`);
    glow.classList.add('ea-reveal-fly');
    skip.focus({ preventScroll: true });
    revealTimer = setTimeout(finishReveal, 1000);
}

export function openArtifact() {
    if (!canOpenArtifact() || document.querySelector('#ew-overlay:not(.ew-out)')) return;
    const state = reconcileArtifact();
    if (dialog?.open) return;
    if (!state.active && state.proposal && state.status === 'proposed' && !seenOffers.has(state.proposal)) {
        seenOffers.add(state.proposal);
        markReady(state);
        reveal();
        return;
    }
    showDialog();
    render(state);
}

function queueAutomaticProposal() {
    clearTimeout(autoTimer);
    if (!ready || !canOpenArtifact() || document.querySelector('#ew-overlay:not(.ew-out)')) return;
    const version = chatVersion;
    autoTimer = setTimeout(() => {
        if (version !== chatVersion || document.hidden || dialog?.open || !canOpenArtifact()
            || document.querySelector('#ew-overlay:not(.ew-out)')) return;
        const state = reconcileArtifact();
        if (state.autoEligible) void proposeArtifact();
    }, 400);
}

export function initArtifact() {
    initArtifactStore();
    const c = ctx();
    const events = c.eventTypes ?? c.event_types;
    c.eventSource.on(events.APP_READY, () => {
        ready = true;
        queueAutomaticProposal();
    });
    c.eventSource.on(events.CHAT_CHANGED, () => {
        chatVersion++;
        closeArtifact(false);
        interaction?.destroy();
        interaction = undefined;
        artifactHost = undefined;
        queueAutomaticProposal();
    });
    for (const event of [events.CHARACTER_MESSAGE_RENDERED, events.GENERATION_ENDED, events.CHAT_CREATED,
        events.GROUP_CHAT_CREATED, events.ONLINE_STATUS_CHANGED, events.CONNECTION_PROFILE_LOADED]) {
        if (event) c.eventSource.on(event, queueAutomaticProposal);
    }
    window.addEventListener('elephant-inventory-changed', queueAutomaticProposal);
    window.addEventListener('online', queueAutomaticProposal);
    document.addEventListener('visibilitychange', queueAutomaticProposal);
    window.addEventListener(ARTIFACT_UPDATED, event => {
        const state = event.detail || getArtifactState();
        markReady(state);
        render(state);
    });
    reducedMotion.addEventListener('change', () => {
        if (reducedMotion.matches) finishReveal();
    });

    const stage = globalThis.ElephantStage;
    if (stage) {
        const handleBack = stage.handleBack;
        stage.handleBack = () => finishReveal() || closeArtifact() || handleBack();
    }
}
