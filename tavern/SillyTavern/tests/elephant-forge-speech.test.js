import test from 'node:test';
import assert from 'node:assert/strict';
import { buildForgePrompt, forgeSpeechFields, parseForgeCard, requestSpeechMode } from '../public/scripts/elephant/forge/speech.js';

const raw = {
    name: 'Rin', description: 'A lighthouse keeper.',
    communication_mode: 'spoken',
    first_mes: 'Rin says “Follow me.”',
    alternate_greetings: ['{{char}}: Wait here.', '*Rin taps the lantern and steps toward the door.*'],
    mes_example: '<START>\n{{char}}: Hello.',
};
const parse = (o, request) => parseForgeCard(JSON.stringify(o), request);

test('the AI wizard reads the explicit Russian constraint from the original request', () => {
    const request = 'Сделай хранительницу маяка, она не умеет разговаривать.';
    assert.equal(requestSpeechMode(request), 'nonverbal');
    const prompt = buildForgePrompt(request, 'Порт у маяка');
    assert.match(prompt, /The requested character is explicitly unable to speak/);
    assert.match(prompt, /Opening scene wish: Порт у маяка/);
    assert.doesNotMatch(prompt, /dialogue-driven/);
    const card = parse(raw, request);
    assert.equal(card.communication_mode, 'nonverbal');
    assert.equal(card.first_mes, raw.alternate_greetings[1]);
    assert.deepEqual(card.alternate_greetings, []);
    assert.equal(card.mes_example, '');
    assert.match(card.description, /cannot speak or use words aloud/);
});

test('if all generated beginnings contradict the capability, no spoken greeting gets saved', () => {
    const card = parse({ ...raw, first_mes: '— Привет!\nОна помахала.', alternate_greetings: [
        "Rin: Let's go.", "Rin speaks softly.", "*She turns.* 'Welcome home.'", 'Rin прошептала своё имя.',
    ] }, 'Немой персонаж');
    assert.match(card.first_mes, /wordless acknowledgment/);
    assert.equal(card.alternate_greetings.length, 0);
});

test('keep the generated scene and establish a persistent in-chat system rule for later messages', () => {
    const story = '*Rain taps on the glass. Rin points toward the far pier, then holds up the lantern.*';
    const card = parse({ ...raw, communication_mode: 'nonverbal', first_mes: story }, 'A lighthouse keeper who uses sign language and never had a voice.');
    assert.equal(card.first_mes, story);
    const fields = forgeSpeechFields(card);
    assert.equal(fields.depth_prompt_depth, '0');
    assert.equal(fields.depth_prompt_role, 'system');
    assert.match(fields.depth_prompt_prompt, /Other characters can speak normally/);
    assert.match(fields.depth_prompt_prompt, /Do not invent telepathy/);
});

test('ordinary, shy, situationally silent, or foreign-language characters keep their dialogue', () => {
    for (const request of ['Она молчаливая и редко говорит.', 'Она пока не может говорить.', 'Она не умеет говорить по-русски.',
        'Её брат не умеет говорить.', "She can't speak French.", 'She is not mute.', 'She is quiet and shy.']) {
        assert.equal(requestSpeechMode(request), '', request);
        const card = parse(raw, request);
        assert.equal(card.first_mes, raw.first_mes, request);
        assert.equal(card.mes_example, raw.mes_example, request);
        assert.deepEqual(forgeSpeechFields(card), {}, request);
    }
});
