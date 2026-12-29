import { waitIntent } from './transition.js';

// Risk words distinguish a consequential question from ordinary dialogue.
const RISKY = [
    'attack', 'strike', 'hit', 'punch', 'kick', 'stab', 'shoot', 'fight', 'parry', 'dodge', 'block', 'grab', 'tackle', 'wrestle', 'throw',
    'sneak', 'hide', 'steal', 'pickpocket', 'lockpick', 'pick the lock', 'climb', 'jump', 'leap', 'run', 'chase', 'escape', 'flee', 'swim',
    'lie', 'bluff', 'deceive', 'trick', 'persuade', 'convince', 'intimidate', 'threaten', 'seduce', 'bribe', 'negotiate', 'haggle', 'beg',
    'search', 'investigate', 'examine', 'track', 'listen', 'spot', 'notice', 'decipher', 'hack', 'repair', 'force', 'break', 'smash', 'pry',
    'resist', 'endure', 'cast', 'spell', 'heal', 'aim', 'try to', 'attempt',
    'атак', 'удар', 'бью', 'бить', 'пинаю', 'стреля', 'дерусь', 'уклоня', 'парир', 'хватаю', 'бросаю', 'крад', 'краду', 'прячусь', 'украд',
    'взлом', 'вскры', 'лезу', 'карабк', 'прыга', 'прыгну', 'бегу', 'убега', 'сбега', 'плыв', 'вру', 'лгу', 'обман', 'блеф', 'убежда', 'уговар',
    'угрожа', 'запуга', 'соблаз', 'подкуп', 'торгу', 'обыск', 'ищу', 'осматрива', 'изуча', 'прислушив', 'выслежива', 'чиню', 'ломаю', 'выбива',
    'сопротивл', 'терплю', 'колду', 'заклин', 'целюсь', 'пытаюсь', 'попробую',
    'flirt', 'tempt', 'charm', 'refuse', 'see through', 'disguise', 'recognize', 'pretend', 'overpower', 'pin',
    'флирт', 'очаров', 'не поддаюсь', 'отказыва', 'вижу насквозь', 'маскир', 'узнаю', 'притворя', 'прижимаю', 'одолеть', 'вырыва',
];


// Only skip recognised low-stakes prose. Unknown actions still go to the judge.
export function worthRefereeing(text, state = {}) {
    const line = String(text || '').trim().toLowerCase();
    if (!line || /^(?:\(\(|\[ooc|ooc:)/i.test(line)) return false;
    if (state.enc || state.clocks?.some(c => c.kind === 'threat' && c.filled < c.size)) return true;
    if (waitIntent(line,state.time)) return false;
    const words = line.replace(/[^\p{L}\p{N}]+/gu,' ').trim();
    if (RISKY.some(word => (' ' + words).includes(' ' + word))) return true;
    if (/^(?:yes|no|okay|ok|thanks|hello|hi|да|нет|ладно|хорошо|спасибо|привет)$/u.test(words)) return false;
    if (/^["«“][^"»”\n]+["»”][.!?]?$/u.test(line) || /^[^.!?*\n]+\?$/u.test(line)) return false;
    if (/[,;:\n]|[.!?].+\p{L}/u.test(line)) return true;
    return !/^(?:я )?(?:рад[аы]? (?:тебя|вас) видеть|как дела|скуча[лй]а? по тебе|улыбаюсь(?: тебе| ей| ему)?|киваю|вздыхаю|молчу|сажусь(?: рядом| на стул| на диван)?|ставлю (?:чашку|кружку|стакан) на стол|пью (?:кофе|чай|воду)|смотрю (?:в окно|на тебя)|good to see you|nice to meet you|i (?:smile|nod|sit down|sigh|sip my tea))$/u.test(words);
}

export function needsCard(settings, verdict) {
    if (!settings.checkCard) return false;
    return !!settings.manualChecks || verdict.position !== 'controlled' || Boolean(verdict.threat || verdict.harm || verdict.cost);
}

export function puzzleFamily(kind) {
    if (['terminal','mix','ritual'].includes(kind)) return 'sequence';
    if (['room','search','chat'].includes(kind)) return 'inspect';
    return kind;
}

// Per-branch history. Ignoring several offers spaces them farther apart.
export function nextPuzzle(old, turn, adaptive = true) {
    const previous = old.pacing || {};
    const family = old.task?.kind || old.result?.kind;
    if (!family || old.turn >= turn) return previous;
    const missed = !adaptive || old.result || old.used ? 0 : Math.min(3, (previous.missed || 0) + 1);
    return { last:puzzleFamily(family), missed, after:old.turn + 4 + missed * 2 };
}

export function puzzleAllowed(pacing, kind, turn) {
    if (!pacing?.last) return true;
    return turn >= pacing.after + (pacing.last === puzzleFamily(kind) ? 5 : 0);
}

const skill = { terminal:'lore', mix:'lore', ritual:'resolve' };
export function bypass(task) {
    if (!task || !Object.hasOwn(skill,task.kind)) return null;
    return { draft:'*Пытаюсь выполнить задачу «' + task.title + '», полагаясь на свои навыки.*',
        verdict:{ check:true, skill:skill[task.kind], dc:9, position:'controlled', label_ru:task.title } };
}
