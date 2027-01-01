import { visibleText } from '../stage/visible.js';
import { render } from './prompts.js';

export const isOutOfCharacter = text => /^\s*(?:(?:[([]\s*)?(?:ooc|вне роли)\s*(?:[\])]|[:：\-–—])|\(\()/iu.test(text ?? '');

export function isAside(msg) {
    return isOutOfCharacter(msg?.mes) || isOutOfCharacter(msg?.extra?.display_text);
}

// An explanation is not another story turn. Only include facts available
// in the HUD or roll receipt. In particular omit NPC plans and hidden stakes.
export function asidePrompt(state) {
    const roll = state?.log?.[0];
    const latestCheck = roll && typeof roll === 'object' ? {
        turn:roll.turn, action:roll.label_ru, dice:roll.dice, modifier:roll.mod,
        total:roll.total, targetNumber:roll.dc, outcome:roll.outcome,
    } : undefined;
    const facts = { turn:state?.turn, clock:state?.time, place:state?.location, latestCheck };
    return render('game_aside',{ facts:JSON.stringify(facts) });
}

const gestures = {
    trembling: /дрож|дрогн|дрогнул|вздр[ао]г|трепет|содрог|trembl|shiver|quiver|shudder/iu,
    breathing: /дыхани|выдох|вздох|breath|gasp/iu,
    pulse: /пульс|сердце|heartbeat|pulse/iu,
    blush: /румян|покрасне|blush|flush/iu,
    gaze: /взгляд|глаза(?:ми)?|вглядел|прищур|gaze|eyes (?:went|widen|narrow|flick)/iu,
    pause: /на (?:долгу|секунд|мгновен)|повисла (?:пауз|тишин)|for a (?:moment|beat|second)|long silence/iu,
    simile: /как будто|словно|точно так же|будто бы|as (?:if|though)/iu,
};
const punctuation = /[^\p{L}\p{N}]+/gu;
const speech = /[«“"](?:[^»”"\n]{1,2048})[»”"]|^\s*[*_]*[—–-]\s+[^\n]+/gmu;
const question = /[?？][\s"'*»”_…!.]*$/u;

function proseOf(text) {
    return text.replace(speech, ' ').replace(/^\s*\[\s*🕐[^\n]*/gmu, '').trim();
}

function fragments(prose) {
    const words = prose.toLowerCase().split(punctuation).filter(Boolean);
    const phrases = new Set();
    for (let i = 4; i < words.length; i++) phrases.add(words.slice(i - 4, i + 1).join(' '));
    return phrases;
}

// Keep evidence local. Feed the writer only feature names, never snippets,
// hidden reasoning, user input, removed swipes or text from a different branch.
export function recentBeats(chat, end = chat.length) {
    const rows = [];
    for (let i = end - 1; i >= Math.max(0, end - 16) && rows.length < 4; i--) {
        const m = chat[i];
        if (!m || m.is_user || m.is_system || m.extra?.elephantAbilityReceipt) continue;
        const text = visibleText(m.mes).slice(-6000);
        if (!text || isOutOfCharacter(text)) continue;
        let prior = i - 1;
        while (prior >= 0 && chat[prior]?.is_system) prior--;
        if (chat[prior]?.is_user && isAside(chat[prior])) continue;
        rows.push({ prose:proseOf(text), question:question.test(text) });
    }
    const repeats = [];
    if (rows.length >= 2) {
        for (const [label, pattern] of Object.entries(gestures)) {
            if (rows.filter(r => pattern.test(r.prose)).length >= 2) repeats.push(label);
        }
        if (rows.slice(0,2).every(r => r.question)) repeats.push('closing questions');
        if (rows.slice(0,2).every(r => r.prose.split(/\r?\n/u).some(line => line.length > 420))) repeats.push('long exposition');
        const latest = fragments(rows[0].prose);
        if (latest.size >= 3 && rows.slice(1).some(r => {
            let hits = 0;
            for (const phrase of fragments(r.prose)) if (latest.has(phrase) && ++hits >= 3) return true;
            return false;
        })) repeats.push('repeated narration');
    }
    return repeats;
}

export function prosePrompt(signals) {
    return render('clear_prose', { recent: signals.join(', ') || 'none' });
}
