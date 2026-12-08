/** A Forge request isn't a roleplay turn. Take only the active preset's prose layer. */
const styleIds = new Set(['et2-fresh', 'et2-style', 'et2-words', 'et2-ru']);
const styleName = /^(?:writing style|prose style|style reference|fresh prose|word choice|language style|стиль письма|стиль прозы|стиль повествования|выбор слов)$/iu;

export function forgePreset(settings, manager) {
    const character = manager?.activeCharacter ?? (manager?.configuration?.promptOrder?.strategy === 'global'
        ? { id: manager.configuration.promptOrder.dummyId } : null);
    const active = character ? manager.getPromptsForCharacter?.(character, true) ?? [] : [];
    const style = active
        .filter(p => !p.marker && (styleIds.has(p.identifier) || styleName.test(String(p.name || '').trim()))
            && (manager.shouldTrigger?.(p, 'normal') ?? true))
        .map(p => String(p.content || '').trim().slice(0, 3000)).filter(Boolean)
        .join('\n\n').slice(0, 6000);
    const temperature = settings?.temp_openai;
    const topP = settings?.top_p_openai;
    return {
        label: String(settings?.preset_settings_openai ?? ''),
        style,
        sampling: {
            temperature: typeof temperature === 'number' && Number.isFinite(temperature) ? Math.min(2, Math.max(0, temperature)) : 0.9,
            ...(typeof topP === 'number' && Number.isFinite(topP) && topP > 0 && topP <= 1 ? { top_p: topP } : {}),
        },
    };
}
