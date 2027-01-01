/*
 * Elephant Memory — контекстный перевод через служебную LLM.
 * Здесь только чистые функции и промпты; работа с ST — в index.js.
 */

import { withoutDrafts } from '../stage/visible.js';

/** Previous defaults: a stored prompt equal to one of these was never edited and is upgraded. */
export const OLD_TRANSLATE_DEFAULTS = {
    translator_system: [`You are a professional literary translator working on an ongoing interactive story (fiction for consenting adults). Translate faithfully and naturally, the way a skilled human translator of novels would.
- Preserve meaning, tone, register, slang, profanity and explicitness exactly. Do not soften, censor, summarize, add or explain anything.
- Keep markup intact: HTML tags and attributes, markdown (*, _, **), quotation marks, line breaks, emoji, and placeholders like ⟦0⟧ must stay exactly where they are. Translate only human-readable text.
- Character names and special terms follow the glossary and stay consistent with previous translations.
- Output only the translation, nothing else.`],
};

export const TRANSLATE_PROMPTS = {
    translator_system: `You are a professional literary translator of adult fiction working on an ongoing interactive story. You translate the way the best human translators of novels do: the result reads as if it had been written in the target language from the start.
- Translate meaning, not words. Rebuild every sentence the way a native writer would say it: change word order, split or merge sentences, swap an English idiom or construction for the natural native one. Never keep an English structure that sounds foreign ("about a minute of his tongue on her" → "через минуту под его языком"; "she breaks with a sound" → "она срывается на крик"; "I'll tell you when to stop being gentle" → "скажу, когда хватит нежничать").
- Dialogue must sound like real people talking: short, colloquial, with the speaker's register. Keep the same people saying "ты" or "вы" consistently.
- Preserve tone, slang, profanity and explicitness exactly, never softer: cock → член, pussy → киска, tits → сиськи, fuck → трахать / блядь (as an oath), cum / come / get off → кончить, wet → мокрая. No medical or euphemistic words in place of plain ones.
- Moans, gasps and broken speech stay sounds and fragments, written the way they are written in the target language (haa → ха-а, mm → м-м, nngh → нн-х, ohh → о-ох), with the same stutters and cut-offs ("p-please" → "п-пожалуйста").
- Names: use the glossary; otherwise transliterate a name once by its sound and keep exactly that spelling every time (Mara → Мара). Keep the gender of every character correct in verbs and adjectives.
- Keep markup intact: HTML tags and attributes, markdown (*, _, **), line breaks, emoji and placeholders like ⟦0⟧ stay exactly where they are. Use «ёлочки» for quotation marks and an em dash for interrupted speech. Translate only human-readable text.
- A protected span of intentional foreign speech stands exactly where its placeholder is. Keep the placeholder in the same order and do not add a translation or explanation for it.
- Do not summarize, add, explain or skip anything. Output only the translation.`,

    translate_edit: `In narration, express every detail economically. Use the concrete action already present. Fold filler and stacked synonyms into it ("Suddenly, without warning, the lock made a soft clicking sound" → "Замок вдруг тихо щёлкнул" in Russian). Distinguish redundant wording from a second action, a telling gesture, tension or a deliberate pause. Keep every actor, clue, digit, time, negation, uncertainty and consequence in order. Never explain subtext or resolve a choice. Translate dialogue in full, with each speaker’s rhythm and intentional repetitions. Keep documents, OOC and game text faithful. Preserve each line, paragraph, tag and placeholder. When unsure, translate in full.`,

    translate_display: `Glossary (original → translation):
{{glossary}}

Current situation, for context only (do not translate):
{{state}}

Previous messages with their translations, for context and consistency (do not translate them again):
{{context}}

Translate the next message from {{speaker}} into {{target}}:
<text>
{{text}}
</text>`,

    translate_input: `Glossary (original → translation):
{{glossary}}

Previous messages, for context only:
{{context}}

{{user}} wrote their next roleplay message in their own language. Translate it into {{internal}}, the language of the story, as {{user}} would write it: keep their intent, tone and every detail of actions and speech; match the story's tense and style; keep formatting such as *actions*, "speech" and (OOC: ...) as is. Do not add anything.
<text>
{{text}}
</text>`,

    recap: `Story so far:
{{long_term}}

Current state:
{{state}}

Latest messages:
{{messages}}

Write a short recap for the player who is returning to this story, in {{target}}: where they are, who is around, what just happened, and which threads are open. Plain sentences or short bullet points, at most {{max_words}} words. Output only the recap.`,
};

/** Быстрый детерминированный хеш строки (djb2). */
export function hashText(s) {
    const str = String(s ?? '');
    let h = 5381;
    for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) | 0;
    return (h >>> 0).toString(36) + ':' + str.length;
}

/** Есть ли в тексте заметная доля кириллицы (сообщение написано по-русски). */
export function hasCyrillic(text) {
    const letters = String(text ?? '').match(/\p{L}/gu) ?? [];
    if (!letters.length) return false;
    const cyr = letters.filter(ch => /[Ѐ-ӿ]/.test(ch)).length;
    return cyr / letters.length > 0.3;
}

// Explicitly marked in-world speech retains its language in the translated view.
export const LANGUAGE_SPAN = /<span\b(?=[^>]*\slang\s*=\s*(?:"[a-z]{2,8}(?:-[a-z0-9]{1,8})*"|'[a-z]{2,8}(?:-[a-z0-9]{1,8})*'|[a-z]{2,8}(?:-[a-z0-9]{1,8})*(?=[\s>])))[^>]*>(?:(?!<\/?span\b)[\s\S])*<\/span\s*>/gi;
const isLanguageSpan = part => /^<span\b[^>]*\slang\s*=/i.test(part);

/**
 * Прячет от переводчика то, что переводить нельзя: HTML-комментарии,
 * <style>/<script>, блоки кода и (опционально) целые VTK-вставки.
 */
export function maskProtected(text, { maskVtk = false } = {}) {
    const parts = [];
    const put = m => {
        parts.push(m);
        return `⟦${parts.length - 1}⟧`;
    };
    let t = String(text ?? '');
    if (maskVtk) t = t.replace(/<!--\s*VTK_START\s*-->[\s\S]*?<!--\s*VTK_END\s*-->/gi, put);
    t = t.replace(/<style[\s\S]*?<\/style>/gi, put);
    t = t.replace(/<script[\s\S]*?<\/script>/gi, put);
    t = t.replace(/```[\s\S]*?```/g, put);
    t = t.replace(/<!--[\s\S]*?-->/g, put);
    t = t.replace(LANGUAGE_SPAN, put);
    return { masked: t, parts };
}

/** Возвращает спрятанные куски на место; потерянные переводчиком — дописывает в конец. */
export function unmaskProtected(text, parts, original) {
    const used = new Set();
    let t = String(text ?? '').replace(/⟦(\d+)⟧/g, (all, n) => {
        const i = Number(n);
        if (i < parts.length && !used.has(i)) {
            used.add(i);
            return parts[i];
        }
        return '';
    });
    const lost = parts.filter((_, i) => !used.has(i));
    if (typeof original === 'string' && lost.some(isLanguageSpan)) return original;
    if (lost.length) t = t.trimEnd() + '\n' + lost.join('\n');
    return t;
}

const FONT_RE = /<font\s+color\s*=\s*["']?(#?[0-9a-fA-F]{3,8})["']?[^>]*>([\s\S]*?)<\/font>/g;
const QUOTE_RE = /<[^>]+>|«[^»]*»|“[^”]*”|„[^“”]*[“”]|"[^"\n]*"/g;
const spokenQuotes = text => [...text.matchAll(QUOTE_RE)].filter(match => !match[0].startsWith('<'));

/** Quoted lines of a text in order, each with the colour of the <font> it sits in (or null). */
export function speechColours(text) {
    const t = String(text ?? '');
    const fonts = [...t.matchAll(FONT_RE)].map(m => ({ from: m.index, to: m.index + m[0].length, color: m[1] }));
    const plainFonts = fonts.length;
    const quotes = spokenQuotes(t).map((m) => {
        const from = m.index, to = m.index + m[0].length;
        const f = fonts.find(x => x.from < to && x.to > from);
        return f ? f.color : null;
    });
    return { quotes, fonts: plainFonts };
}

/**
 * Translators sometimes drop or mangle <font color> around speech, and every voice loses its colour.
 * If the translation has fewer intact colour tags than the original, the colours are put back by order:
 * the n-th quoted line of the translation takes the colour of the n-th quoted line of the original.
 */
export function keepSpeechColours(original, translated) {
    const src = speechColours(original);
    if (!src.fonts || !src.quotes.some(Boolean)) return translated;
    const tr = String(translated ?? '');
    const open = (tr.match(/<font\b[^>]*>/gi) ?? []).length;
    const closed = (tr.match(/<\/font>/gi) ?? []).length;
    const now = speechColours(tr);
    const wanted = src.quotes.filter(Boolean).length;
    if (open === closed && open >= src.fonts && now.quotes.filter(Boolean).length >= wanted) return tr;
    // rebuild: drop what is left of the colour tags, colour the quoted lines again
    const bare = tr.replace(/<\/?font\b[^>]*>/gi, '');
    const count = spokenQuotes(bare).length;
    if (!count) return tr;
    const one = new Set(src.quotes.filter(Boolean));
    let i = 0;
    return bare.replace(QUOTE_RE, (q) => {
        if (q.startsWith('<')) return q;
        // same number of lines: one to one; otherwise only a single-voice message is safe to recolour
        const color = count === src.quotes.length ? src.quotes[i] : (one.size === 1 && !src.quotes.includes(null) ? [...one][0] : null);
        i++;
        return color ? `<font color=${color.startsWith('#') ? color : '#' + color}>${q}</font>` : q;
    });
}

/** Убирает обёртки, которые модели иногда добавляют вокруг перевода. */
export function cleanTranslation(text) {
    let t = String(text ?? '').trim();
    const m = t.match(/^<text>\s*([\s\S]*?)\s*<\/text>$/i);
    if (m) t = m[1];
    t = t.replace(/^(?:translation|перевод)\s*:\s*\n/i, '');
    return t.trim();
}

/** Объединяет общий и чатовый глоссарии; строки вида «Original = Перевод». */
export function mergeGlossary(...sources) {
    const lines = [];
    const seen = new Set();
    for (const src of sources) {
        for (const raw of String(src ?? '').split('\n')) {
            const line = raw.trim();
            if (!line || line.startsWith('#')) continue;
            const key = line.split(/=|→|->/)[0].trim().toLowerCase();
            if (seen.has(key)) continue;
            seen.add(key);
            lines.push(line);
        }
    }
    return lines.join('\n');
}

/**
 * Пары «оригинал / перевод» для предыдущих сообщений — переводчик держит
 * единые имена и стиль. Берём только сообщения, у которых перевод есть.
 */
/** Укорачивает сообщение для контекста: без VTK, комментариев и стилей. */
export function stripForContext(text, maxChars = 1200) {
    let t = withoutDrafts(String(text ?? '')
        .replace(/<!--\s*VTK_START\s*-->[^]*?(?:<!--\s*VTK_END\s*-->|$)/giu, '')
        .replace(/<(style|script)\b[^>]*>[^]*?(?:<\/\1\s*>|$)/giu, '')).trim();
    if (t.length > maxChars) t = t.slice(0, maxChars) + '…';
    return t;
}

export function buildContextPairs(chat, beforeIdx, count, names = {}, permitted = null) {
    const out = [];
    for (let i = beforeIdx - 1, considered = 0; i >= 0 && considered < count; i--) {
        const m = chat[i];
        if (!m || m.is_system) continue;
        considered++;
        const name = m.name || (m.is_user ? names.user : names.char) || (m.is_user ? 'User' : 'Character');
        const cache = m.extra?.em_tr;
        const shown = m.extra?.display_text;
        const tr = !cache || (!cache.hidden && cache.text === shown && cache.src === hashText(m.mes)) ? shown : '';
        // A paraphrase may contain none of the private literal's words. Drop
        // both sides of the pair whenever either version discloses a secret.
        if (permitted && (!permitted(m.mes) || !permitted(tr))) continue;
        if (tr && tr !== m.mes) out.unshift(`[${name} — original]\n${stripForContext(m.mes)}\n[${name} — translation]\n${stripForContext(tr)}`);
        else out.unshift(`[${name}]\n${stripForContext(m.mes)}`);
    }
    return out.join('\n\n');
}

export function escapeHtml(s) {
    return String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}
