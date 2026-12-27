// Reproducible, offline game loop stress test. Usage: node tests/soak-game.mjs [first seed] [campaigns] [turns]
import assert from 'node:assert/strict';
import * as E from '../public/scripts/elephant/game/engine.js';
import * as A from '../public/scripts/elephant/game/abilities.js';
import * as X from '../public/scripts/elephant/game/encounter.js';
import { scenePlay, resolveTask, commitTask } from '../public/scripts/elephant/game/interaction.js';
import { advanceThreads } from '../public/scripts/elephant/game/threads.js';

const [first=1, runs=3, turns=80] = process.argv.slice(2).map(Number);
let bytes = 0;
const names = ['Анна','Лев','Софья','Глеб','Мария','Игорь','Саша','Ирина'];
for (let seed = first; seed < first + runs; seed++) {
    let value = seed;
    const random = () => (value = (Math.imul(value,1664525) + 1013904223) >>> 0) / 4294967296;
    const pick = a => a[Math.floor(random() * a.length)];
    let s = A.learn(E.ensureState(E.newState({ eroge: random() > .5, location:'Вокзал', pace:pick(['fast','medium','slow']) })), 'echo');
    for (let turn = 1; turn <= turns; turn++) {
        try {
            const name = pick(names);
            const quote = name + ' указывает на конверт №' + turn;
            const kind = pick(['invite','support','mutual','pause','pressure','']);
            const reply = quote + '. На площади ждут известий.';
            const npc = { name, present:true, trust:pick([0,5,-3]), affection:4, attraction:5, intimacy:pick(['kiss','sex','']),
                bond:{ kind, quote }, plan:random() < .1 ? { op:'set', goal_ru:'Встретиться', step_ru:'Прийти', after_minutes:35, destination_ru:'Вокзал' } : undefined };
            const report = { npcs:[npc], minutes:pick([1,3,5,20,70,480]), scene_changed:random()<.1,
                play:{ news:[{quote}], task:{ title:'Проверить', kind:'ritual', quote, steps:['A','B','C'] },
                    window:random()<.2 ? {quote, actions:['Осматриваюсь']} : null } };
            if (turn % 7 === 0) {
                const { state } = E.applyReport(s, report, { advanceStatuses:false });
                assert.equal(state.time, s.time);
                assert.equal(state.turn,s.turn);
            }
            if (random() < .12) {
                s = A.cast(s, { id:'echo', target:name, tune:pick(['power','sustain']) }, { rng:random }).state;
            }
            if (random() < .2) {
                const check = { skill:pick(Object.keys(E.SKILLS)), dc:9, position:'risky', target:name };
                const { state, record } = E.resolveCheck(s, check, { rng:random, channel:true });
                assert.ok(Number.isFinite(record.total));
                s = state;
            }
            if (turn % 13 === 0) {
                const combat = X.startEncounter(s, { kind:'combat', partner:name });
                const options = X.playableOptions(combat);
                if (options.length) {
                    const { state } = X.resolveRound(combat,pick(options),{dice:[3,5]});
                    assert.ok(Object.values(state.enc.bars).every(Number.isFinite));
                }
            }
            const before = JSON.stringify(s);
            const result = E.applyReport(s, report, { reply, random, autoPace:true });
            assert.equal(JSON.stringify(s),before);
            assert.ok(result.state.time >= s.time);
            s = result.state;
            scenePlay(s,report,reply,[{ name:'Конверт',quote:'конверт' }]);
            advanceThreads(s,[{phase:'open',title:name,quote}],reply);
            assert.equal(s.turn,turn);
            assert.equal(Boolean(s.play.window),Boolean(report.play.window));
            assert.ok(s.play.news.length <= 6);
            const n = E.resolveNpc(s,name);
            if (n?.court?.pause) assert.equal(E.readiness(n,E.readyOpts(s)).ready,0);
            if (random() < .1 && s.play.task) {
                const order = pick([[0,1,2],[2,1,0]]);
                const r = resolveTask(s.play.task, order);
                s.play.order = order;
                assert.equal(commitTask(s,r.draft),true);
                assert.equal(s.play.result.sequenceCorrect,order[0] === 0);
                assert.equal(commitTask(s,r.draft),false);
            }
            if (turn % 5 === 0) {
                const saved = JSON.stringify(s);
                bytes = Math.max(bytes,saved.length);
                const loaded = E.ensureState(JSON.parse(saved));
                assert.equal(E.narratorBlock(loaded),E.narratorBlock(s));
                s = loaded;
            }
            assert.ok(E.energyOf(s) >= 0 && E.energyOf(s) <= E.STRESS_MAX);
        } catch (error) {
            console.error({seed,turn});
            throw error;
        }
    }
}
console.log(JSON.stringify({first,runs,turns,bytes}));
