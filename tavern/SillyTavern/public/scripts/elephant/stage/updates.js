// The native bridge owns the network, files and installer. Never pass a URL
// or a file name supplied by the page to the installer.
const mib = n => (n / 1e6).toFixed(1).replace('.', ',') + ' МБ';
const available = new Set(['available', 'ready', 'permission']);
export function updateView(state, busy = false) {
    const { status, current, version, checkedAt, size, downloaded, message } = state;
    const value = size > 0 ? Math.max(0, Math.min(1, downloaded / size)) : 0;
    const latest = version ? 'Версия ' + version : 'Обновление';
    const stamp = checkedAt ? new Date(checkedAt).toLocaleString('ru-RU', { day:'numeric', month:'short', hour:'2-digit', minute:'2-digit' }) : '';
    const action = (label, command) => ({ label, command });
    const check = action('Проверить', 'check');
    const install = action('Установить', 'install');
    const states = {
        idle: ['Обновления', 'Установлена версия ' + current, check],
        checking: ['Ищу обновления…', 'Установлена версия ' + current],
        current: ['Версия актуальна', current + (stamp ? ' · Проверено ' + stamp : ''), check],
        available: [latest, 'Доступна для загрузки · ' + mib(size), action('Скачать', 'download')],
        downloading: ['Скачивание · ' + Math.floor(value * 100) + '%', mib(downloaded) + ' из ' + mib(size), action('Отменить', 'cancel')],
        verifying: ['Проверяю файл…', 'Сверяю версию и подпись приложения'],
        ready: ['Готова версия ' + version, busy ? 'Дождись завершения ответа.' : message || 'Android попросит подтвердить установку. Игра закроется.', busy ? null : install],
        permission: ['Разрешение Android', 'Разреши установку приложений из этого источника и вернись в игру.', busy ? null : action('Настройки Android', 'install')],
        error: ['Обновление не завершено', message || 'Проверь подключение и повтори попытку.', check],
    };
    const [title, detail, primary] = Object.hasOwn(states, status) ? states[status] : states.idle;
    return { title, detail, primary, value, notify:available.has(status), status };
}

export function mountUpdates(root, open) {
    const app = globalThis.ElephantApp;
    if (!app?.updateState || !app?.updateAction || !root) return;
    root.innerHTML = `
        <section class="et-updater" aria-label="Обновления приложения">
            <div class="et-up-info">
                <i class="fa-solid fa-cloud-arrow-down" aria-hidden="true"></i>
                <div><strong role="status"></strong><small></small></div>
            </div>
            <progress max="1" aria-label="Скачано"></progress>
            <div class="et-up-actions"><button type="button"></button><button type="button" class="et-up-again">Проверить</button></div>
            <label>Автообновление
                <select aria-label="Автообновление">
                    <option value="wifi">Скачивать в безлимитной сети</option>
                    <option value="notify">Только проверять</option>
                    <option value="off">Выключено</option>
                </select>
            </label>
        </section>`;
    const panel = root.firstElementChild;
    const primary = panel.querySelector('button');
    const secondary = panel.querySelector('.et-up-again');
    const mode = panel.querySelector('select');
    const progress = panel.querySelector('progress');
    const shortcut = document.querySelector('#et-sheet-hub .et-up-link');
    const menu = document.querySelector('#et-header [data-et-act="hub"]');
    if (shortcut && open) shortcut.onclick = open;
    const busy = () => document.body.matches('.et-generating,.em-tr-veil');
    function refresh() {
        let state;
        try { state = JSON.parse(app.updateState()); } catch { return; }
        if (!state?.status) return;
        const view = updateView(state, busy());
        panel.dataset.status = view.status;
        const title = panel.querySelector('strong');
        if (title.textContent !== view.title) title.textContent = view.title;
        panel.querySelector('small').textContent = view.detail;
        mode.value = state.mode;
        progress.hidden = view.status !== 'downloading';
        progress.value = view.value;
        primary.hidden = !view.primary;
        primary.textContent = view.primary?.label || '';
        primary.dataset.command = view.primary?.command || '';
        secondary.hidden = !view.notify;
        primary.parentElement.hidden = secondary.hidden && primary.hidden;
        menu?.classList.toggle('et-up-dot', view.notify);
        if (shortcut) {
            shortcut.hidden = !view.notify;
            shortcut.querySelector('span').textContent = (view.status === 'available' ? 'Новая версия ' : 'Можно установить ') + state.version;
        }
    }
    function send(command) {
        if (!command || (command === 'install' && busy())) return;
        const nonce = window.__etUpdateNonce;
        if (nonce) app.updateAction(nonce + ':' + command);
    }
    primary.onclick = () => send(primary.dataset.command);
    secondary.onclick = () => send('check');
    mode.onchange = () => send('mode:' + mode.value);
    window.addEventListener('et-update', refresh);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
    let wasBusy = busy();
    new MutationObserver(() => {
        if (wasBusy !== busy()) { wasBusy = busy(); refresh(); }
    }).observe(document.body, { attributes:true, attributeFilter:['class'] });
    refresh();
    return refresh;
}
