import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../public/scripts/elephant/game/engine.js';
import * as X from '../public/scripts/elephant/game/encounter.js';
import * as A from '../public/scripts/elephant/game/abilities.js';
import { gridLayout } from '../public/scripts/elephant/game/place-history.js';
import { scenePlay, commitTask, resolveTask, calendar, approaches, sharedDebts } from '../public/scripts/elephant/game/interaction.js';

const fresh = () => E.ensureState(E.newState({location:'Рынок',eroge:true}));
const high = () => E.ensureNpc({name:'Ли',present:true, stage:6, sceneStage:6, attraction:100, openness:100, trust:100, affection:100, lust:100, pace:'fast'});
function step(s,kind,quote,attrs={}) {
    return E.applyReport(s,{ npcs:[{name:'Ли',present:true,bond:{kind,quote},...attrs}] }, {reply:quote}).state;
}

test('high stats, magical control and an old boost cannot skip a shared history', () => {
    const s = fresh();
    const n = s.npcs['ли'] = high();
    n.boost = {scene:0, steps:7};
    assert.ok(E.readiness(n,E.readyOpts(s)).ready <= 1);
    const setup = {skill:'charm', intimacy_push:true, target:'Ли', dc:4};
    const win = E.resolveCheck(s,setup,{dice:[6,6]}).state;
    assert.equal(E.canBeClose(win,'Ли'),false);
    const first = step(s,'invite','Ли делает первый шаг.',{intimacy:['sex']});
    assert.equal(first.npcs['ли'].times,0);
    const same = step(first,'invite','Ли делает первый шаг!');
    assert.equal(same.npcs['ли'].court.moments.length,1);
    const second = step(same,'mutual','Ли признаётся во взаимности.');
    const third = step(second,'invite','Ли предлагает уединиться.');
    assert.equal(E.canBeClose(third,'Ли'),true);
    E.status.addAbility(third.npcs['ли'],'hypnosis',{left:2});
    assert.equal(E.canBeClose(third,'Ли'),false);
    assert.ok(!s.npcs['ли'].court);
});

test('pressure, a pause and a new scene revoke access. Only a fresh invitation can reopen it', () => {
    let s = fresh();
    s.npcs['ли'] = high();
    s = step(s,'support','Ли благодарит за помощь.');
    s = step(s,'mutual','Ли отвечает на признание.');
    s = step(s,'invite','Ли приглашает остаться.');
    assert.ok(E.canBeClose(s,'Ли'));
    const other = E.applyReport(s,{scene_changed:true,npcs:[{name:'Ли'}]}).state;
    assert.ok(!E.canBeClose(other,'Ли'));
    const locked = X.startEncounter(s,{kind:'nsfw',partner:'Ли'});
    const move = { kind:'act',stage:8, power:1, skill:'charm', en:'Advance' };
    assert.equal(X.resolveRound(locked,move,{dice:[6,6]}).round,null);
    s = step(s,'pause','Ли просит остановиться.');
    assert.ok(!approaches(s.npcs['ли']).some(([action]) => action.includes('вдвоём')));
    s = step(s,'pressure','Ли отступает от настойчивых уговоров.');
    assert.equal(s.npcs['ли'].trust,94);
    s = step(s,'mutual','Ли снова улыбается.');
    assert.equal(E.readiness(s.npcs['ли'],E.readyOpts(s)).ready,0);
    s = step(s,'invite','Ли сама предлагает вернуться к разговору.');
    assert.ok(E.canBeClose(s,'Ли'));
});

test('object facts, time windows and news respect evidence, location, turns and secrets', () => {
    const s = fresh();
    s.skills.insight = 2;
    const quote = 'Ли отворачивается.';
    const item = {name:'Замок',quote:'Замок'};
    const reply = quote + ' Замок открыт. Рынок закрывается. Код 98765.';
    s.secrets = [{ fact:'Код 98765', literals:['98765'] }];
    scenePlay(s,{ play:{ props:[{name:'Замок',quote:'Замок открыт.'}], window:{quote,actions:['Проверяю дверь']},
        tell:'Тайный план',news:[{quote:'Код 98765.'},{quote:'Рынок закрывается.',place:'Рынок'}] } },reply,[item]);
    assert.deepEqual(s.play.window.actions,['Проверяю дверь']);
    assert.equal(s.play.tell,undefined);
    assert.equal(s.play.news.length,1);
    assert.equal(s.play.props[0].quote,'Замок открыт.');
    s.turn++;
    scenePlay(s,{},'Пауза.');
    assert.equal(s.play.window,undefined);
    assert.equal(s.play.props[0].quote,'Замок открыт.');
    s.location = 'Башня';
    s.turn += 6;
    scenePlay(s,null,'');
    assert.deepEqual(s.play.props,[]);
    assert.deepEqual(s.play.news,[]);
});

test('only an unchanged puzzle draft on its original turn counts, once', () => {
    const s = fresh();
    const quote = 'Три знака светятся.';
    const task = {kind:'ritual',quote,title:'Сложить знаки',steps:['Вода','Свет','Земля']};
    scenePlay(s,{play:{task}},quote);
    assert.equal(resolveTask(task,[1,1,1]),null);
    assert.equal(resolveTask(task,[1,0,2]).success,false);
    s.play.order = [0,1,2];
    const draft = resolveTask(task,s.play.order).draft;
    assert.equal(commitTask(s,draft + ' ещё'),false);
    assert.equal(commitTask({...s,turn:s.turn+1},draft),false);
    assert.equal(commitTask(s,draft),true);
    assert.equal(commitTask(s,draft),false);
    assert.match(E.narratorBlock(s),/sequenceCorrect":true/);
});

test('calendar and memory actions only include known plans and direct obligations', () => {
    const s = fresh();
    const n = s.npcs['ли'] = high();
    s.time = '2026-03-31T23:45';
    n.plan = { known:true, dueAt:'2026-04-01T00:10', step:'Созвониться' };
    s.npcs['ира'] = {name:'Ира',plan:{...n.plan,known:false}};
    assert.deepEqual(calendar(s).map(row => row.minutes),[25]);
    n.plan.completedAt = n.plan.dueAt;
    assert.equal(calendar(s).length,0);
    s.obligations = [{from:'ли',to:'@player',status:'open'},{from:'ира',to:'ли',status:'open'}];
    assert.equal(sharedDebts(s,n).length,1);
});

test('a spell or consumable costs resources exactly once on a reroll', () => {
    const s = A.learn(fresh(),'echo');
    E.addItem(s,{name:'Отмычка',skill:'finesse',bonus:2,qty:2,consumable:true});
    const v = {skill:'finesse',dc:8};
    const plain = E.rollSetup(s,v);
    const {record,state} = E.resolveCheck(s,v,{item:'Отмычка',channel:true,rerolled:true,risk:true,dice:[6,6]});
    assert.equal(record.mod,plain.mod+5);
    assert.equal(state.gear['Отмычка'].qty,1);
    assert.equal(state.stress,4);
    assert.equal(E.rollSetup(state,v).magic,false);
    assert.equal(s.stress,0);
});

test('spell duration and energy match the tuned preview even at maximum rank', () => {
    const s = A.learn(fresh(),'echo');
    s.npcs['ли'] = high();
    s.abilities[0].xp = 10;
    const a = {id:'echo',target:'Ли',tune:'sustain'};
    const normal = A.learned(s,'echo');
    const result = A.cast(s,a,{rng:()=>.99});
    assert.equal(result.ok,true);
    assert.equal(result.state.stress,normal.cost+2);
    assert.equal(result.state.npcs['ли'].statuses[0].left,normal.turns+2);
    assert.ok(A.preview(s,a).text.includes(String(normal.turns+2)));
});

test('large atlas routes pass through gutters and keep the original place identities', () => {
    const {positions,width,height,link} = gridLayout(500,128,56);
    assert.equal(new Set(positions.map(p => p.x+','+p.y)).size,500);
    for (const [i,p] of positions.entries()) {
        assert.ok(p.x>64 && p.y>28 && p.x<width-64 && p.y<height-28);
        if (i) assert.equal(link(i-1,i).length,2);
        const line = link(i,(i+177)%500);
        for (const [k,v] of line.entries()) if (k) assert.ok(v.x===line[k-1].x || v.y===line[k-1].y);
    }
});

test('a repeated inventory report never spends a second tool and ordinary gear still works', () => {
    const s = fresh();
    const v = {skill:'lore',dc:8};
    E.addItem(s,{name:'Справочник',skill:'lore',bonus:1});
    const base = E.rollSetup(s,v).mod;
    E.addItem(s,{name:'Свиток',skill:'lore',bonus:2,qty:3,consumable:true});
    const setup = E.rollSetup(s,v);
    assert.deepEqual(setup.item,{name:'Свиток',bonus:1});
    assert.equal(setup.mod,base);
    const {state,record} = E.resolveCheck(s,v,{item:'Свиток',dice:[4,4]});
    assert.equal(record.mod,base+1);
    const next = E.applyReport(state,{items_used:['Свиток']}).state;
    assert.equal(next.gear['Свиток'].qty,2);
    assert.equal(E.applyReport(next,{items_used:['Свиток']}).state.gear['Свиток'].qty,1);
});

test('two tracker entries for one person cannot stack gains or override a refusal', () => {
    const s = fresh();
    const n = s.npcs['ли'] = high();
    n.aliases = ['Лилия'];
    n.trust = 32;
    const rows = [
        {name:'Ли',trust:5,bond:{kind:'invite',quote:'Ли улыбается.'}},
        {name:'Лилия',trust:5,bond:{kind:'pressure',quote:'Хватит уговаривать.'}},
    ];
    for (const npcs of [rows,rows.slice().reverse()]) {
        const updated = E.applyReport(s,{npcs},{reply:'Ли улыбается. Хватит уговаривать.'}).state.npcs['ли'];
        assert.equal(updated.trust,26);
        assert.equal(updated.court.pause,true);
        assert.equal(updated.court.moments.length,0);
    }
});

test('malformed report fields do not swallow the rest of the turn', () => {
    const {state} = E.applyReport(fresh(),{goals:{},clocks:true,npcs:[{name:'Ли',intimacy:'constructor'}]});
    assert.equal(state.turn,1);
    assert.equal(E.resolveNpc(state,'constructor'),null);
    const {record} = E.resolveCheck(state,{skill:'constructor',dc:8,target:'constructor'},{dice:[4,3]});
    assert.ok(Number.isFinite(record.total));
    state.npcs.one = {name:'Анна Волкова'};
    state.npcs.two = {name:'Анна Купер'};
    assert.equal(E.resolveNpc(state,'Анна'),null);
});

test('a card draw commits on sending, honours the chosen risk and survives reload', () => {
    const s = fresh();
    const quote = 'Ли сдаёт карты.';
    const task = {kind:'cards',quote,title:'Старшая карта',steps:['Вызов','Блеф','Осторожность']};
    scenePlay(s,{play:{task}},quote);
    const order = [0,2];
    s.play.order = order;
    const ranks = [.99,0];
    const draft = resolveTask(task, order).draft;
    assert.equal(commitTask(s,draft,()=>ranks.shift()),true);
    assert.equal(s.play.result.outcome,'win');
    assert.equal(s.play.result.risk,2);
    const loaded = E.ensureState(JSON.parse(JSON.stringify(s)));
    assert.equal(commitTask(loaded,draft),false);
    assert.deepEqual(loaded.play.result,s.play.result);
});

test('in a group only the clearly identified speaker earns a relationship moment', () => {
    const s = fresh();
    const update = (quote) => {
        const npcs = ['Ли', 'Мира'].map(name => ({ name, present:true, bond:{ kind:'mutual', quote } }));
        return E.applyReport(s, { npcs }, { reply:quote }).state.npcs;
    };
    const people = update('Мира тихо отвечает взаимностью.');
    assert.equal(people['мира'].court.moments.length, 1);
    assert.ok(!people['ли'].court);
    for (const quote of ['«И ты мне!»', 'Ли и Мира смеются.', 'Лилия отвечает.']) {
        assert.ok(Object.values(update(quote)).every(n => !n.court));
    }
});

test('a concurrent status or departure invalidates an invitation even if the person quickly returns', () => {
    let s = fresh();
    s.npcs['ли'] = high();
    s = step(s,'support','Ли благодарит за поддержку.');
    s = step(s,'mutual','Ли берёт тебя за руку.');
    s = step(s,'invite','Ли зовёт остаться.');
    assert.ok(E.canBeClose(s, 'Ли'));
    const reply = 'Ли засыпает на диване.';
    const row = {name:'Ли', present:true, bond:{kind:'invite', quote:reply}, intimacy:['kiss']};
    const statuses = [{ id:'asleep', who:'Ли', on:true, turns:1, evidence:reply }];
    const asleep = E.applyReport(s, {npcs:[row], statuses}, {reply}).state;
    assert.equal(asleep.npcs['ли'].court.moments.length, 3);
    assert.ok(!asleep.npcs['ли'].court.invite);
    assert.ok(!asleep.npcs['ли'].sess);
    const away = E.applyReport(s, {npcs:[]}).state;
    assert.ok(!away.npcs['ли'].court.invite);
    for (const state of [asleep, away]) {
        const back = E.applyReport(state, {npcs:[{name:'Ли'}]}).state;
        assert.ok(!E.canBeClose(back, 'Ли'));
    }
    assert.ok(E.canBeClose(s,'Ли'));
});

test('removed objects stay gone when the same reply also contains their clickable names', () => {
    const s = fresh();
    const item = {name:'Замок', quote:'Замок'};
    scenePlay(s, {}, 'Замок висит на двери.', [item]);
    assert.equal(s.play.props.length, 1);
    const quote = 'Замок унесли.';
    const changes = [{name:item.name, quote, removed:true}, {name:item.name, quote}];
    for (const props of [changes, changes.slice().reverse()]) {
        s.turn++;
        scenePlay(s, {play:{props}}, quote, [item]);
        assert.deepEqual(s.play.props, []);
    }
});
