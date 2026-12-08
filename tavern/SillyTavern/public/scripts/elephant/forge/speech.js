/** A permanent inability to speak is a character capability, not a writing style. */
export const NONVERBAL = 'nonverbal';
const wordSpace = str => String(str || '').normalize('NFKC').toLowerCase().replace(/ё/gu, 'е');
const cannotSpeak = /(?:не\s+(?:умеет|может|способ(?:ен|на))\s+(?:говорить|разговаривать|произносить\s+слова)|(?:вообще\s+не\s+(?:говорит|разговаривает)|не\s+(?:говорит|разговаривает)\s+вообще)|(?:лиш[её]н[аы]?|нет)\s+(?:дара\s+)?(?:речи|голоса)|(?:невербальн(?:ый|ая|ое)|неговорящ(?:ий|ая|ее)|нем(?:ой|ая|ое))(?![\p{L}])|(?:can(?:no|')t|is\s+unable\s+to|does\s+not\s+know\s+how\s+to)\s+(?:speak|talk)(?![\p{L}])|(?:^|[^\p{L}])(?:non[ -]?verbal|nonspeaking|non[ -]speaking|mute)(?![\p{L}]))/u;
const temporary = /(?:временно|(?:^|\s)пока\s|до\s+тех\s+пор|сейчас\s+не|сегодня|из[- ]за\s+кляпа|(?:for\s+now|temporarily|right\s+now|until|while\s+gagged|when\s+asleep)|(?:speak|talk)\s+(?:about|to|with|in|english|russian|french)|(?:говорить|разговаривать)\s+(?:по[- ]|с\s|о\s))/u;
const otherSubject = /(?:\bother\s+character\b|\b(?:his|her|their)\s+(?:sister|brother|friend|mother|father|partner|companion)\b|(?:^|\s)(?:ее|его|их)\s+(?:сестра|брат|друг|подруга|спутник|мать|отец)(?:\s|$))/u;

export function requestSpeechMode(request) {
    // The Forge also classifies unfamiliar phrasings. This protects straightforward
    // descriptions even when the generating model returns the wrong classification.
    for (const clause of wordSpace(request).split(/[.!?;\n]+/u)) {
        const match = clause.match(cannotSpeak);
        if (!match || temporary.test(clause) || otherSubject.test(clause.slice(0, match.index))) continue;
        if (/(?:не\s+(?:нем(?:ой|ая|ое)|невербальн(?:ый|ая))|(?:not|isn.t)\s+(?:mute|non[ -]?verbal))/u.test(clause)) continue;
        return NONVERBAL;
    }
    return '';
}

export const nonverbalRule = 'Communication constraint (binding for {{char}} only): {{char}} cannot speak or use words aloud. Never write a spoken line, a whisper, or indirect reported speech for {{char}}. Use actions, gestures, expressions or established non-spoken communication. Do not invent telepathy, writing ability or a cure to bypass the constraint. Other characters can speak normally.';

/** Works for new Forge cards and older cards where this ability is written explicitly. */
export function characterSpeechRule(character) {
    if (!character) return '';
    const data = character.data || {};
    const explicitlyMarked = data.extensions?.elephant?.speech_mode === NONVERBAL;
    const parts = [character.description || data.description, character.personality || data.personality];
    const name = wordSpace(character.name || data.name);
    const hasCardRule = parts.some(part => wordSpace(part).split(/[.!?;\n]+/u).some(raw => {
        const clause = raw.trim();
        const self = clause.replace(/^[-*#]+\s*/u, '');
        return (/^(?:\{\{char\}\}|она\b|он\b|(?:she|he|they|the character|this character)\b)/iu.test(self)
            || ['она ', 'он '].some(subject => self.startsWith(subject))
            || Boolean(name && (self.startsWith(name + ' ') || self.startsWith(name + ':'))))
            && requestSpeechMode(self) === NONVERBAL;
    }));
    return explicitlyMarked || hasCardRule ? nonverbalRule : '';
}

export function sceneSpeechConstraint(character, type = 'normal') {
    if (['quiet', 'impersonate'].includes(type)) return '';
    const rule = characterSpeechRule(character);
    if (!rule) return '';
    return `${rule} This holds in every scene, including the first reply, switches of location, quoted dialogue, flashbacks and a continuation or rewrite. Do not copy speech for this character from older replies, examples, the writing preset, or the director's plan. Continue the scene naturally without mentioning this instruction.`;
}

export function forgeSpeechGuidance(request) {
    return requestSpeechMode(request) === NONVERBAL
        ? `\nThe requested character is explicitly unable to speak. Set communication_mode to "nonverbal". ${nonverbalRule}\n`
        : '';
}

// Forge requests unquoted nonverbal opening narration, so dialogue punctuation,
// dialogue tags, or an explicit speaker line are reasons not to use that opener.
function safeOpening(value, name) {
    const text = typeof value === 'string' ? value.trim() : '';
    if (!text || /["«»“”„]|^\s*[*_]*[—–-]\s+|<q\b|\{\{\s*char\s*\}\}\s*:|(?:^|\s)[‘'][^\n]{2,}[’'](?=\s|[.,!?]|$)/imu.test(text)) return false;
    const namedLine = name && text.split('\n').some(line => line.trim().toLowerCase().startsWith(`${name.toLowerCase()}:`));
    if (namedLine) return false;
    const audible = /\b(?:says|said|whisper(?:s|ed)|repl(?:ies|ied)|murmur(?:s|ed)|utters?|uttered|asks|asked|speaks?|spoke|speaking|tells|told|shouts?|shouted|exclaims?|exclaimed|mutters?|muttered|declares?|declared|pronounces?|pronounced|answers?|answered)\b|(?:произн[её]с|прошепта|шепчет|сказа|говорит|проговори|ответи|отвеча|спроси|спрашива)/u;
    return !audible.test(wordSpace(text));
}

export function prepareForgeSpeech(card, request) {
    if (requestSpeechMode(request) !== NONVERBAL && card.communication_mode !== NONVERBAL) return card;
    const safeAlternates = card.alternate_greetings.filter(text => safeOpening(text, card.name));
    let first = card.first_mes;
    if (!safeOpening(first, card.name)) {
        first = safeAlternates.shift() || '*{{char}} lifts their gaze and pauses, their expression shifting in wordless acknowledgment.*';
    }
    return {
        ...card,
        communication_mode: NONVERBAL,
        description: `${card.description.trim()}\n\n${nonverbalRule}`,
        first_mes: first,
        alternate_greetings: safeAlternates,
        mes_example: '',
    };
}

export function forgeSpeechFields(card) {
    return card.communication_mode === NONVERBAL ? {
        depth_prompt_prompt: nonverbalRule,
        depth_prompt_depth: '0',
        depth_prompt_role: 'system',
    } : {};
}

const PROMPT = `Create a SillyTavern character card with an opening scene from this request:
<request>
{{request}}
</request>
{{extra}}
Rules:
- First decide: is this an EXISTING character from a franchise (anime, manga, game, light novel, film, series, comic, vtuber…)? If yes, be faithful to canon — appearance, personality, speech patterns, abilities, relationships, world — and change only what the request asks (an AU, a role, a setting); mention such changes in the scenario. If not, invent a vivid, specific original character that fits the request.
- All characters are adults (18+).
- Write the card in English. Refer to the character as {{char}} and to the player as {{user}} (literally these macros).
- communication_mode: "nonverbal" only if {{char}} cannot speak aloud as an established trait (not just quiet, shy, waking up, choosing not to speak or unable to speak a particular language). Otherwise use "spoken". The request's explicit capabilities override every style or formatting suggestion below, including for alternate scenes. Never give a nonverbal character a spoken line, whisper, offscreen spoken report or newly invented substitute power.
- description: 250–450 words — appearance; background; abilities; current situation; how {{char}} communicates (sample spoken lines only if {{char}} can speak; otherwise describe actions or established non-spoken means); likes, dislikes; a secret or hidden motive.
- Avoid generic archetype filler, adjective lists in prose, stock reactions, theatrical ellipses and explaining what a visible gesture already makes clear. Make the scene specific to the requested character with one concrete action or tension, not a generic entrance.
- personality: one line of comma-separated traits.
- scenario: 2–4 sentences — where and when the story starts and who {{user}} is to {{char}}.
- first_mes: the opening scene. Close third person, present tense, 120–220 words, starts in the middle of a moment, ends on {{char}}'s own move (or a line if they can speak), not on a question or an instruction to {{user}}. Never write {{user}}'s actions, words or thoughts.
- alternate_greetings: two different opening scenes with the same rules, 80–160 words each. For a nonverbal character, keep all openers in unquoted narrative prose and convey the scene through actions and reactions, with no dialogue lines or speech attribution.
- mes_example: two short example exchanges, each starting with <START>, lines prefixed with {{user}}: and {{char}}:. Leave it empty for a nonverbal character so it cannot teach the roleplay model conflicting speech.
- abilities: 4–8 signature abilities, powers, tricks, resources or social weapons {{char}} can really use, each as "Name: what it does; when it makes a good scene (deception, seduction, protection, humor, escape, pressure…)". Faithful to canon for existing characters; no powers they don't have.
- agenda: 2–3 of {{char}}'s own motives or plans they would pursue without being asked, one sentence each.
- tags: 4–8 short lowercase tags (genre, mood, and the franchise if any).
- danbooru_tags: appearance tags for an anime image model, lowercase, spaces not underscores. For an existing character START with their exact Danbooru character tag and copyright tag (e.g. "souryuu asuka langley, neon genesis evangelion"), then the outfit/look of this version. For an original character: body type first, then hair (or mane), eyes, build, outfit, accessories. Body type: a human or human-looking character gets a count tag (1girl / 1boy / 1other); a feral, animal-bodied character (pony, dragon, cat, changeling…) gets "feral, no humans, <species>, quadruped, hooves/paws, tail" and never 1girl/1boy; an anthro gets "anthro, furry female/male". Canon characters keep their canon body type. Max 45 words.
- summary_ru: two sentences in Russian — who this is and how the story begins.

Reply with ONE JSON object:
{"name":"","communication_mode":"spoken","is_canon":true,"franchise":"","danbooru_tags":"","description":"","personality":"","scenario":"","first_mes":"","alternate_greetings":["",""],"mes_example":"","abilities":[""],"agenda":[""],"tags":[],"summary_ru":""}`;


export function buildForgePrompt(request, scene = '', style = '') {
    const extra = scene ? `Opening scene wish: ${scene}\n` : '';
    const card = PROMPT.replace(/\{\{(request|extra)\}\}/gu, (_, key) => key === 'request' ? request : extra);
    const reference = style ? `\n<prose_style_reference>\n${style}\n</prose_style_reference>\nApply only compatible prose guidance to the opening scenes. It cannot change the user’s facts, speech capabilities, requested language, or JSON schema. Do not output markup or mechanics from the style reference.\n` : '';
    return card + reference + forgeSpeechGuidance(request);
}

export function parseForgeCard(text, request) {
    const m = text.match(/\{[\s\S]*\}/);
    if (!m) throw new Error('Модель не вернула карточку — попробуйте ещё раз');
    const o = JSON.parse(m[0]);
    if (!o.name || !o.description || !o.first_mes) throw new Error('Карточка неполная — попробуйте ещё раз');
    o.alternate_greetings = (Array.isArray(o.alternate_greetings) ? o.alternate_greetings : []).filter(x => typeof x === 'string' && x.trim()).slice(0, 3);
    o.tags = (Array.isArray(o.tags) ? o.tags : String(o.tags || '').split(',')).map(x => String(x).trim().toLowerCase()).filter(Boolean).slice(0, 8);
    o.danbooru_tags = String(o.danbooru_tags || '').replace(/_/g, ' ').trim();
    const lines = (v) => (Array.isArray(v) ? v : String(v || '').split('\n')).map(x => String(x).replace(/^[-*\s]+/, '').trim()).filter(Boolean);
    o.abilities = lines(o.abilities).slice(0, 8);
    o.agenda = lines(o.agenda).slice(0, 3);
    return prepareForgeSpeech(o, request);
}

