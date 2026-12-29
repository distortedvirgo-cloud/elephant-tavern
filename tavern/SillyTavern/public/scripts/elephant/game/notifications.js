// Only events that change the player's next decision or mark a milestone interrupt
// the story. Journal entries are recorded independently, including silent changes.
import { VARIANTS, TAGS } from './encounter.js';

function urgency(n) {
    switch (n.kind) {
        case 'harm': return n.to > n.from ? 3 : 0;
        case 'spent': case 'goal_failed': case 'limit': case 'enc_limit': case 'push_fail':
        case 'ally_hit': case 'molest': return 3;
        case 'risk': return n.hit ? 3 : 0;
        case 'clock': return n.to >= n.size && n.from < n.size ? 3 : 0;
        case 'status': return n.name ? 0 : 3;
        case 'enc_result': return 2;
        case 'level': case 'goal_done': case 'stage': case 'enc_escape': return 1;
        default: return 0;
    }
}

export function highlight(notes) {
    let note = null;
    let priority = 0;
    for (const candidate of notes) {
        const score = urgency(candidate);
        if (score && score >= priority) {
            note = candidate;
            priority = score;
        }
    }
    return note ? { note, priority } : null;
}

// Store only the visible summary, not the encounter, options or private model data.
export function encounterResult(enc) {
    const variant = VARIANTS[enc.variant];
    const r = enc.result || {};
    const personal = enc.kind === 'nsfw';
    const won = personal ? (enc.variant === 'duel' ? 'Победа' : enc.variant === 'her_lead' ? 'Она довольна' : 'Блаженство')
        : enc.variant === 'chase' ? (enc.role === 'chaser' ? 'Догнал' : 'Оторвался') : 'Победа';
    const lost = personal ? (enc.variant === 'your_lead' ? 'Она остановила сцену' : 'Она победила') : 'Поражение';
    const titles = { won, lost, early:'Слишком рано', draw:'Вместе', fled:personal ? 'Ты вырвался' : 'Удалось уйти' };
    const text = Object.hasOwn(titles,enc.status) ? titles[enc.status] : 'Сцена окончена';
    const sub = [enc.title_ru || variant?.ru, r.xp ? '+' + r.xp + ' опыта' : ''].filter(Boolean).join(' · ');
    const details = ['Раундов · ' + enc.round];
    if (personal) {
        details.push('Звёзды · ' + (r.stars || 0) + ' из 3', 'Её оргазмы · ' + (enc.herPeaks || 0), 'Вместе · ' + (enc.together ? 'да' : 'нет'));
        for (const [stat, label] of [['affection','Привязанность'],['attraction','Влечение'],['trust','Доверие']]) {
            const change = r.rel?.[stat];
            if (change) details.push(label + ' ' + (change > 0 ? '+' : '') + change);
        }
        for (const item of enc.found || []) {
            if (!Object.hasOwn(TAGS,item.tag)) continue;
            const label = item.kind === 'spot' ? 'Чувствительное место' : item.kind === 'like' ? 'Нравится' : 'Не нравится';
            details.push(label + ' · ' + TAGS[item.tag]);
        }
    }
    return { text, sub, details, tone:['won','draw','fled'].includes(enc.status) ? 'gold' : enc.status === 'ended' ? 'info' : 'bad' };
}
