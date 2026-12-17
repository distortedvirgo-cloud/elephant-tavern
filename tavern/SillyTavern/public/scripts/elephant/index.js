import { render as gamePrompt } from './game/prompts.js';
import { initOoc } from './ooc/index.js';
/*
 * Elephant Core — client side. Loaded by script.js during app start-up
 * (not through the extension manager):
 *   memory — Elephant Memory (chronicle, state card, critic, translation);
 *   stage  — mobile shell, living scene, NanoGPT art;
 *   game   — referee, dice, HUD, bonds, goals;
 *   proactive — characters write first (with the server scheduler);
 *   chat   — gestures, long-press actions, reply ideas;
 *   artifact — the story item, its actions and history;
 *   welcome — first-run setup (name, NanoGPT key, models);
 *   power  — the character controls the app (scene, colours, title cards, glitch, whispers);
 *   forge  — character generator (canon-aware cards + Anima avatars);
 *   director — the character's own plan before each reply (helper model);
 *   cost   — what each turn and day costs (NanoGPT balance);
 *   voices — one dialogue colour per character, owned by the app;
 *   transfer — a chat and its character in one file, to move between installs.
 * Generation calls globalThis.ElephantCore.beforeGenerate (see
 * runGenerationInterceptors): memory, then the director, then the game engine.
 */
import { init as initMemory } from './memory/index.js';
import { init as initStage } from './stage/index.js';
import { init as initGame, beforeGenerate as gameBeforeGenerate } from './game/index.js';
import { init as initProactive } from './proactive/index.js';
import { init as initChat } from './chat/index.js';
import { initArtifact } from './artifact/index.js';
import { init as initWelcome } from './welcome/index.js';
import { init as initPower } from './power/index.js';
import { init as initForge } from './forge/index.js';
import { sceneSpeechConstraint } from './forge/speech.js';
import { ctx } from './stage/helper.js';
import { init as initCost } from './cost/index.js';
import { init as initVoices } from './voices/index.js';
import { init as initTransfer } from './transfer/index.js';
import { init as initDirector, beforeGenerate as directorBeforeGenerate } from './director/index.js';

async function beforeGenerate(chat, contextSize, abort, type) {
    let stop = false;
    const guard = (immediately) => { if (immediately) stop = true; abort(immediately); };
    const memory = globalThis.elephantMemory_interceptor;
    if (typeof memory === 'function') {
        try { await memory(chat, contextSize, guard, type); } catch (e) { console.error('[Elephant Core] memory interceptor', e); }
        if (stop) return;
    }
    const c = ctx();
    const speech = sceneSpeechConstraint(c.groupId ? null : c.characters?.[c.characterId], type);
    c.setExtensionPrompt('elephant_character_speech', speech, 1 /* IN_CHAT */, 0, false, 0 /* SYSTEM */);
    const pace = c.extensionSettings?.elephant_stage?.autoPace !== false && !['quiet', 'impersonate'].includes(type);
    const game = globalThis.ElephantGame;
    const active = pace && game?.isActive?.();
    const inRound = active && game.currentState()?.enc?.status === 'active';
    const timing = active && !inRound ? gamePrompt('time_cut') : '';
    c.setExtensionPrompt('elephant_auto_pace', pace && !inRound ? [gamePrompt('auto_pace'), timing].filter(Boolean).join('\n') : '', 1, 0, false, 0);
    await directorBeforeGenerate(chat, contextSize, guard, type);
    await gameBeforeGenerate(chat, contextSize, guard, type);
}

export async function initElephantCore() {
    globalThis.ElephantCore = { version: 2, beforeGenerate };
    for (const [name, init] of [['memory', initMemory], ['stage', initStage], ['game', initGame], ['proactive', initProactive], ['chat', initChat], ['welcome', initWelcome], ['artifact', initArtifact], ['ooc', initOoc], ['power', initPower], ['forge', initForge], ['director', initDirector], ['cost', initCost], ['voices', initVoices], ['transfer', initTransfer]]) {
        try {
            await init();
        } catch (e) {
            console.error(`[Elephant Core] ${name} failed to start`, e);
        }
    }
}
