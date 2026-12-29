import assert from 'node:assert/strict';
import test from 'node:test';
import * as E from '../public/scripts/elephant/game/engine.js';
import { cutLimit, pacePrompt } from '../public/scripts/elephant/game/tempo.js';
import { waitIntent, daylight } from '../public/scripts/elephant/game/transition.js';
import { worthRefereeing } from '../public/scripts/elephant/game/flow.js';

const fresh = (time='2026-12-31T15:30') => E.ensureState(E.newState({ time, location:'Площадь' }));
const run = (s, playerText, reply, report, extra) =>
    E.applyReport(s, report, { playerText, reply, autoPace:true, ...extra }).state;

test('a stalled, elapsed or hidden appointment cannot freeze time, next visible date still caps waits', () => {
    const s = fresh();
    s.npcs.s = E.ensureNpc({name:'Юна',plan:{known:true,blocked:true,dueAt:'2026-12-31T15:00'}});
    assert.equal(cutLimit(s),1440);
    s.npcs.s.plan.blocked = false;
    assert.equal(cutLimit(s),1440);
    s.npcs.s.plan = {known:false,dueAt:'2026-12-31T15:45'};
    assert.equal(cutLimit(s,'Жду до вечера'),150);
    s.npcs.b = E.ensureNpc({name:'Джо',plan:{known:true,dueAt:'2026-12-31T16:10'}});
    assert.equal(cutLimit(s,'Жду до вечера'),40);
    const prompt = pacePrompt(s,'Жду до вечера');
    assert.ok(prompt.includes('2026-12-31T16:10') && !prompt.includes('15:45'));
    assert.equal(run(s,'Жду до вечера','Наступил вечер.',{}, {elapsed:600}).time,'2026-12-31T16:10');
});

test('plain wait is a local intent, mixed, risky and quoted dialogue are not', () => {
    const s = fresh();
    for (const [text, minutes] of [['Жду до вечера.',150],['Жду до 18 часов',150],['*Жду до 01:30*',600],['I wait until dawn',870],['Сплю 2 часа',120],['Жду полчаса',30],['rest for 45 minutes',45]]) {
        assert.equal(waitIntent(text,s.time)?.minutes,minutes,text);
        assert.equal(worthRefereeing(text,s),false,text);
        assert.equal(cutLimit(s,text),minutes);
    }
    for (const t of ['«Жду до утра»','OOC: жду до утра','Жду до 29:62','Жду до утра и краду ключ','Жду до вечера?', 'I wait for hours then ambush her']) {
        assert.equal(waitIntent(t,s.time),null);
    }
    assert.ok(worthRefereeing('Жду до вечера',{...s,clocks:[{kind:'threat',filled:0,size:4}]}));
    assert.equal(cutLimit({...s,enc:{status:'active'}},'Жду до утра'),0);
});

test('the response must reach the destination, never override an earlier interruption', () => {
    const s = fresh();
    const target = 'Жду до вечера';
    assert.equal(run(s,target,'К вечеру тучи рассеялись.',null).time,'2026-12-31T18:00');
    assert.equal(run(s,target,'Собираешься ждать.',null).time,'2026-12-31T15:35');
    const interruption='Постучали в дверь.';
    assert.equal(run(s,target,interruption,{minutes:8,interruption},{elapsed:150}).time,'2026-12-31T15:38');
    assert.equal(run(s,target,'Внезапно раздался выстрел.',{minutes:4}).time,'2026-12-31T15:34');
    assert.equal(run(s,target,'«К вечеру я вернусь», — сказал он.',{minutes:2}).time,'2026-12-31T15:32');
    assert.equal(run(s,target,'К вечеру тучи рассеялись.',{}, {elapsed:45}).time,'2026-12-31T16:15');
    assert.equal(run(s,'Жду до 02:15','На часах 02:15.',null).time,'2027-01-01T02:15');
    assert.equal(run(s,'Жду до 02:15','На часах 02:15.',null,{autoPace:false}).time,'2026-12-31T15:35');
    assert.equal(run(s,'Жду до 02:15','На часах 02:15.',null,{advanceStatuses:false}).time,s.time);
});

test('daylight rolls over and local weather needs visible evidence with no provider', () => {
    const s = fresh();
    const rain = run(s,'Жду до вечера','К вечеру пошёл дождь.',null);
    assert.equal(rain.weather,'rain');
    assert.equal(daylight(rain.time),'dusk');
    assert.equal(daylight(run(rain,'Жду до полуночи','В полночь зажглись фонари.',null).time),'night');
    assert.equal(daylight(run(rain,'Жду до утра','Настало утро.',null).time),'dawn');
    assert.equal(run(rain,'Смотрю','Дождь прекратился.',null).weather,'clear');
    assert.equal(run(rain,'Смотрю','Если пошёл снег, надо одеться.',null).weather,'rain');
    assert.equal(run(rain,'Смотрю','Начался снег.',{weather:'fog'}).weather,'fog');
});
