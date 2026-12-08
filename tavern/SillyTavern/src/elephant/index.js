/*
 * Elephant Core — server side.
 *
 * The cheap "helper" model (scene reading, game referee and reporter, image
 * prompts) is called from here, with the NanoGPT key SillyTavern already
 * stores. The browser no longer needs a Connection Manager profile, and a
 * request keeps running even if the WebView is suspended mid-call.
 *
 *   POST /api/elephant/complete  { model, messages, max_tokens?, temperature?, json? }
 *   POST /api/elephant/models    → [{ id, name, input, output }] (USD per 1M tokens)
 *   GET  /api/elephant/health
 *   POST /api/elephant/proactive/get     { key }            → entry + global model
 *   POST /api/elephant/proactive/set     { key, enabled?, frequency?, quietFrom?, quietTo?, model? }
 *   POST /api/elephant/proactive/touch   { key, lastActivity?, snapshot }  (chat is alive; the user answered)
 *   POST /api/elephant/proactive/now     { key }            → write a message immediately (test)
 *   POST /api/elephant/inbox             → pending messages
 *   POST /api/elephant/inbox/ack         { ids }
 */
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import fetch from 'node-fetch';

import { readSecret, SECRET_KEYS } from '../endpoints/secrets.js';
import { loadConfig, saveConfig, loadInbox, reachOut, startScheduler, FREQUENCY } from './proactive.js';

export const router = express.Router();
startScheduler();

// Overridable for tests.
const NANOGPT = process.env.ELEPHANT_NANOGPT_URL || 'https://nano-gpt.com/api/v1';
const TIMEOUT_MS = 90_000;

let modelsCache = { at: 0, list: [] };

function nanoKey(request) {
    return readSecret(request.user.directories, SECRET_KEYS.NANOGPT);
}

async function callNano(key, body) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), body.max_tokens > 8192 ? TIMEOUT_MS * 2 : TIMEOUT_MS);
    try {
        const res = await fetch(`${NANOGPT}/chat/completions`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
            body: JSON.stringify(body),
            signal: controller.signal,
        });
        const text = await res.text();
        let data = null;
        try { data = JSON.parse(text); } catch { /* not json */ }
        return { ok: res.ok, status: res.status, data, text };
    } finally {
        clearTimeout(timer);
    }
}

/** NanoGPT balance in USD (spendable, pending usage included). Used to show what a turn cost. */
router.post('/balance', async (request, response) => {
    try {
        const key = nanoKey(request);
        if (!key) return response.status(400).json({ error: 'no-key' });
        const url = process.env.ELEPHANT_NANOGPT_BALANCE_URL || NANOGPT.replace(/\/v1\/?$/, '') + '/check-balance';
        const res = await fetch(url, { method: 'POST', headers: { 'x-api-key': key, 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(15_000) });
        const data = await res.json().catch(() => null);
        if (!res.ok || !data) return response.status(502).json({ error: 'upstream', status: res.status });
        const usd = Number(data.usd_spendable_balance ?? data.usd_balance);
        return response.json({ usd: Number.isFinite(usd) ? usd : null });
    } catch (error) {
        return response.status(500).json({ error: 'internal', message: String(error?.message || error) });
    }
});

router.get('/health', (_request, response) => response.json({ ok: true, core: 'elephant', version: 1 }));

router.post('/complete', async (request, response) => {
    try {
        const key = nanoKey(request);
        if (!key) return response.status(400).json({ error: 'no-key', message: 'Нет ключа NanoGPT — сохраните его в «Подключении».' });

        const { model, messages, max_tokens = 400, temperature = 0.4, top_p, json = false } = request.body ?? {};
        if (!model || !Array.isArray(messages) || !messages.length) {
            return response.status(400).json({ error: 'bad-request' });
        }

        let visualParts = 0;
        const normalized = [];
        for (const message of messages) {
            if (!message || typeof message !== 'object') return response.status(400).json({ error: 'bad-message' });
            const role = String(message.role || 'user');
            let content = String(message.content ?? '');
            if (Array.isArray(message.content)) {
                if (role !== 'user' || message.content.length > 3) return response.status(400).json({ error: 'bad-multimodal-message' });
                content = [];
                for (const part of message.content) {
                    if (part?.type === 'text' && typeof part.text === 'string') {
                        content.push({ type: 'text', text: part.text });
                    } else if (part?.type === 'image_url' && typeof part.image_url?.url === 'string'
                        && part.image_url.url.length <= 1_000_000
                        && /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(part.image_url.url)
                        && visualParts++ === 0) {
                        content.push({ type: 'image_url', image_url: { url: part.image_url.url } });
                    } else {
                        return response.status(400).json({ error: 'bad-multimodal-part' });
                    }
                }
            }
            normalized.push({ role, content });
        }
        const body = {
            model: String(model),
            messages: normalized,
            max_tokens: Math.max(16, Math.min(16_384, Math.trunc(Number(max_tokens)) || 400)),
            temperature: Math.max(0, Math.min(2, Number(temperature) || 0)),
            stream: false,
        };
        if (typeof top_p === 'number' && Number.isFinite(top_p) && top_p > 0 && top_p <= 1) body.top_p = top_p;
        if (json) body.response_format = { type: 'json_object' };

        let result = await callNano(key, body);
        // Some providers reject response_format — retry once without it.
        if (!result.ok && json && result.status >= 400 && result.status < 500) {
            delete body.response_format;
            result = await callNano(key, body);
        }
        if (!result.ok) {
            const message = visualParts ? `Image input rejected (HTTP ${result.status})` : result.data?.error?.message || result.text?.slice(0, 300) || `HTTP ${result.status}`;
            console.warn('[Elephant Core] helper call failed:', result.status, message);
            return response.status(502).json({ error: 'upstream', status: result.status, message });
        }

        const choice = result.data?.choices?.[0];
        const content = choice?.message?.content ?? choice?.text ?? '';
        return response.json({ content: String(content), finish_reason: choice?.finish_reason, usage: result.data?.usage ?? null, model: result.data?.model ?? model });
    } catch (error) {
        const aborted = error?.name === 'AbortError';
        console.error('[Elephant Core] complete error:', aborted ? 'timeout' : error);
        return response.status(aborted ? 504 : 500).json({ error: aborted ? 'timeout' : 'internal', message: String(error?.message || error) });
    }
});

router.post('/models', async (_request, response) => {
    try {
        if (Date.now() - modelsCache.at < 30 * 60_000 && modelsCache.list.length) return response.json(modelsCache.list);
        const res = await fetch(`${NANOGPT}/models?detailed=true`);
        if (!res.ok) return response.json(modelsCache.list);
        /** @type {any} */
        const data = await res.json();
        const list = (Array.isArray(data?.data) ? data.data : []).map((m) => {
            const p = m.pricing ?? {};
            const input = Number(p.prompt ?? p.input ?? NaN);
            const output = Number(p.completion ?? p.output ?? NaN);
            return {
                id: m.id,
                name: m.name || m.id,
                // NanoGPT reports per-token or per-1M prices depending on the field; normalise to per 1M.
                input: Number.isFinite(input) ? (input < 0.01 ? input * 1e6 : input) : null,
                output: Number.isFinite(output) ? (output < 0.01 ? output * 1e6 : output) : null,
            };
        }).filter(m => m.id);
        modelsCache = { at: Date.now(), list };
        return response.json(list);
    } catch (error) {
        console.error('[Elephant Core] models error:', error);
        return response.json(modelsCache.list);
    }
});

// ------------------------------------------------------------------ proactive messages

const cleanKey = (k) => String(k || '').slice(0, 300);

router.post('/proactive/get', (request, response) => {
    const cfg = loadConfig(request.user.directories);
    const entry = cfg.characters[cleanKey(request.body?.key)] ?? null;
    response.json({ entry: entry ? { ...entry, snapshot: undefined } : null, model: cfg.model, frequencies: FREQUENCY });
});

router.post('/proactive/set', (request, response) => {
    const key = cleanKey(request.body?.key);
    if (!key) return response.status(400).json({ error: 'no-key' });
    const cfg = loadConfig(request.user.directories);
    const b = request.body ?? {};
    if (typeof b.model === 'string') cfg.model = b.model.slice(0, 200);
    const entry = cfg.characters[key] ??= { key, enabled: false, frequency: 'normal', quietFrom: 23, quietTo: 9, unanswered: 0 };
    if (typeof b.enabled === 'boolean') entry.enabled = b.enabled;
    if (FREQUENCY[b.frequency]) entry.frequency = b.frequency;
    for (const k of ['quietFrom', 'quietTo']) if (Number.isFinite(Number(b[k]))) entry[k] = Math.max(0, Math.min(23, Number(b[k])));
    if (typeof b.entryModel === 'string') entry.model = b.entryModel.slice(0, 200);
    saveConfig(request.user.directories, cfg);
    response.json({ entry: { ...entry, snapshot: undefined }, model: cfg.model });
});

router.post('/proactive/touch', (request, response) => {
    const key = cleanKey(request.body?.key);
    if (!key) return response.status(400).json({ error: 'no-key' });
    const cfg = loadConfig(request.user.directories);
    const entry = cfg.characters[key];
    if (!entry) return response.json({ ok: true, tracked: false });
    const snap = request.body?.snapshot;
    if (snap && typeof snap === 'object') {
        entry.snapshot = {
            charName: String(snap.charName || '').slice(0, 80),
            userName: String(snap.userName || '').slice(0, 80),
            chatFile: String(snap.chatFile || '').slice(0, 300),
            card: String(snap.card || '').slice(0, 4000),
            state: String(snap.state || '').slice(0, 4000),
            messages: (Array.isArray(snap.messages) ? snap.messages : []).slice(-8)
                .map(m => ({ name: String(m.name || '').slice(0, 80), is_user: Boolean(m.is_user), mes: String(m.mes || '').slice(0, 800) })),
        };
    }
    if (request.body?.userActive) {
        entry.lastActivity = Date.now();
        entry.unanswered = 0;
    }
    saveConfig(request.user.directories, cfg);
    response.json({ ok: true, tracked: true });
});

router.post('/proactive/now', async (request, response) => {
    try {
        const cfg = loadConfig(request.user.directories);
        const entry = cfg.characters[cleanKey(request.body?.key)];
        if (!entry?.snapshot) return response.status(400).json({ error: 'no-snapshot', message: 'Откройте чат с персонажем, чтобы он запомнил разговор.' });
        if (!readSecret(request.user.directories, SECRET_KEYS.NANOGPT)) return response.status(400).json({ error: 'no-key', message: 'Нет ключа NanoGPT.' });
        if (!(entry.model || cfg.model)) return response.status(400).json({ error: 'no-model', message: 'Не выбрана модель.' });
        const item = await reachOut(request.user.directories, cfg, entry);
        return item ? response.json(item) : response.status(502).json({ error: 'empty', message: 'Модель не ответила.' });
    } catch (e) {
        return response.status(502).json({ error: 'upstream', message: String(e.message || e) });
    }
});

router.post('/inbox', (request, response) => {
    response.json(loadInbox(request.user.directories).filter(x => !x.delivered));
});

router.post('/inbox/ack', (request, response) => {
    const ids = new Set((request.body?.ids || []).map(String));
    const inbox = loadInbox(request.user.directories).map(x => (ids.has(x.id) ? { ...x, delivered: Date.now() } : x));
    fs.writeFileSync(path.join(request.user.directories.root, 'elephant', 'inbox.json'), JSON.stringify(inbox.slice(-50), null, 1));
    response.json({ ok: true });
});
