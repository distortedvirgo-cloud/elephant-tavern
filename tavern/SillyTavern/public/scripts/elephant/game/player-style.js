// A bounded window of actual choices on this branch. No raw messages, guesses
// about the player or extra provider calls. Settings have priority over hints.
const skip = /^(?:\(?continue\)?|дальше|продолжай|продолжить|пропусти(?: рутину)?|перемотай|skip ahead|fast forward|…|\.{2,})[.!…\s]*$/iu;
const explore = /(?:^|[^\p{L}])(?:осматрива|осмотрю|обследу|присматрива|рассматрива|разглядыва|обыскива|исследу|сопоставля|сравнива|прислушива|изуча|inspect|examine|investigate|look around|search |explore|compare )/iu;
const talk = /^(?:["«“–—]|(?:я )?(?:спрашива|отвеча|говорю|признаюсь|уточня|предлага|объясня|шепчу)|(?:i )?(?:say |ask |tell |explain ))/iu;
const count = (input, char) => (input || '').split(char).length - 1;

function classify(text) {
    const input = String(text || '').trim().slice(0,600);
    if (skip.test(input) || /^(?:жду до |перемотай до |пропустим |skip to |wait until )/iu.test(input)) return 's';
    if (talk.test(input)) return 'd';
    if (explore.test(input)) return 'e';
    if (input.endsWith('?')) return 'd';
    return '.';
}

// Invalidating the generation in chat metadata prevents a reset from being
// silently undone by swiping back to an old message snapshot.
export function preferences(state, config) {
    if (config?.enabled === false) return null;
    const p = state?.style;
    if (!p || typeof p.moves !== 'string' || typeof p.ideas !== 'string' || p.version !== (config?.version || 0)) return null;
    return p;
}

export function learnStyle(s, config, text, idea) {
    const input = String(text || '').trim();
    if (config?.enabled === false || s.enc || !input || /^(?:\(\(|[[(]?(?:ooc|вне роли)[:\s]|\/)/iu.test(input)) return;
    const old = preferences(s, config);
    const moves = ((old?.moves || '') + classify(input)).slice(-8);
    const ideas = ((old?.ideas || '') + (idea === 'picked' ? '+' : idea === 'shown' ? '-' : '')).slice(-4);
    s.style = { version:config?.version || 0, moves, ideas };
}

export function tendencies(state, config) {
    const p = preferences(state, config);
    if (!p) return {};
    const chat = count(p.moves,'d');
    const search = count(p.moves,'e');
    const cut = count(p.moves,'s');
    return {
        brisk: cut >= 2 && cut >= chat && cut >= search,
        focus: chat >= 3 && chat > search && chat > cut ? 'dialogue'
            : search >= 3 && search > chat && search > cut ? 'exploration' : '',
        quiet:p.ideas.endsWith('---'),
    };
}

export function allowAutomatic(state, config) {
    return !tendencies(state,config).quiet || state.turn % 4 === 0;
}

export function styleHint(state, config, render) {
    const { focus } = tendencies(state,config);
    if (focus === 'dialogue' && Object.values(state.npcs || {}).some(n => n.present)) return render('style_dialogue');
    if (focus === 'exploration') return render('style_exploration');
    return '';
}
