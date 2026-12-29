import assert from 'node:assert/strict';
import test from 'node:test';
import * as E from '../public/scripts/elephant/game/engine.js';
import { preferences, learnStyle, styleHint, tendencies, allowAutomatic } from '../public/scripts/elephant/game/player-style.js';
import { observations, placeContext, trimPlaceSources } from '../public/scripts/elephant/game/place-memory.js';
import { hashText } from '../public/scripts/elephant/memory/translate.js';
import { scenePlay } from '../public/scripts/elephant/game/interaction.js';

const base = () => E.ensureState(E.newState({time:'2026-05-01T22:20',location:'Мастерская'}));
function observe(s, name, quote, more={}, report={}, reply=quote) {
    return E.applyReport(s,{play:{props:[{name,quote,lasting:true,...more}]},...report},
        {reply,source:[1,hashText(reply),0]}).state;
}

test('place evidence survives travel and is only sent on site or en route', () => {
    const original = base();
    const damage = observe(original,'Окно','Окно разбито.');
    const away = E.applyReport(damage,{location_ru:'Парк',minutes:60}).state;
    assert.equal(placeContext(away,'Осматриваюсь'), '');
    assert.match(placeContext(away,'Иду в «Мастерская»'),/Окно разбито/);
    const home = E.applyReport(away,{location_ru:'Мастерская'}).state;
    assert.equal(observations(home,'мастерская').length,1);
    const fixed = observe(home,'окно','Мастер починил окно.');
    assert.doesNotMatch(placeContext(fixed,''),/разбито/);
    assert.match(placeContext(fixed,''),/починил/);
    assert.match(placeContext(home,''),/разбито/);
    assert.equal(original.places,undefined);
});

test('a dropped item belongs to the previous location until recovered, never awarded by place memory', () => {
    const left = observe(base(),'Ключ','Ключ остался на столе.',{left:true,previous:true},{location_ru:'Двор'});
    assert.equal(observations(left,'Мастерская').length,1);
    assert.deepEqual(observations(left,'Двор'),[]);
    assert.ok(!left.items.includes('Ключ'));
    const next = E.applyReport(left,{items_gained:[{name_ru:'Ключ'}],location_ru:'Мастерская'}).state;
    assert.ok(next.items.includes('Ключ'));
    assert.deepEqual(observations(next,'Мастерская'),[]);
    const recovered = observe(left,'ключ','Ты забрал ключ.',{removed:true},{location_ru:'Мастерская'});
    assert.deepEqual(observations(recovered,'Мастерская'),[]);
});

test('evidence expires on a new swipe or edited source, quotes and secrets are checked on read', () => {
    const line = 'Закрыт переход к реке.';
    const s = observe(base(),'переход',line);
    for (const m of [{mes:'Другое'}, {mes:line,swipe_id:1}, undefined]) {
        const copy=structuredClone(s);
        trimPlaceSources(copy,[{},m]);
        assert.deepEqual(observations(copy,s.location),[]);
    }
    trimPlaceSources(s,[{},{mes:line}]);
    assert.equal(s.places.length,1);
    s.secrets=[{fact:'переход к реке',literals:['реке'],knownBy:[]}];
    assert.equal(placeContext(s,''),'');
    assert.deepEqual(observations(s,s.location),[]);
    for (const [name,quote,reply] of [['Парк','Парк закрыт.','Тишина.'],['мост','Кафе закрыто.'],['дверь','Возможно, дверь заперта.'],['дверь','Дверь <img>'],['дверь','Закрыта дверь.','«Закрыта дверь.»']]) {
        assert.equal(observe(base(),name,quote,{}, {}, reply).places,undefined);
    }
});

test('temporary observations clear in the morning and do not invalidate permanent repairs', () => {
    const s=observe(base(),'Окно','Окно починили.');
    s.shop={location:s.location,turn:s.turn,available:true};
    const night=observe(s,'Магазин','Магазин закрыт на ночь.');
    assert.equal(night.shop,null);
    const day=E.applyReport(night,{minutes:600}).state;
    assert.deepEqual(observations(day,s.location).map(row=>row.name),['Окно']);
    for (let i=0; i<60; i++) {
        const next = observe(day,'дверь','Закрыта дверь '+i+'.',{}, {location_ru:'Дом '+Math.floor(i/8)});
        Object.assign(day,next);
    }
    assert.equal(day.places.length<=24,true);
    assert.ok(observations(day,day.location).length<=4);
});

test('style adapts to played moves only and forgets prior focus without copying text', () => {
    const s=base();
    const config={version:2};
    for (const line of ['«Ты где?»','Я спрашиваю о времени', 'Куда дальше?']) learnStyle(s,config,line,'shown');
    assert.equal(tendencies(s,config).focus,'dialogue');
    assert.equal(styleHint(s,config,x=>x),'');
    s.npcs.one={present:true};
    assert.equal(styleHint(s,config,x=>x),'style_dialogue');
    assert.equal(allowAutomatic({...s,turn:5},config),false);
    assert.equal(allowAutomatic({...s,turn:8},config),true);
    const old = structuredClone(s.style);
    for (const text of ['OOC: Дальше','/cmd', '((проверка))']) learnStyle(s,config,text);
    assert.deepEqual(s.style,old);
    for (let i=0;i<12;i++) learnStyle(s,config,'*Осматриваю ажурную шкатулку.*','picked');
    assert.equal(allowAutomatic(s,config),true);
    assert.equal(styleHint(s,config,x=>x),'style_exploration');
    assert.equal(s.style.moves.length,8);
    assert.doesNotMatch(JSON.stringify(s.style),/шкатулку/);
    assert.ok(!preferences(s,{version:3}));
    assert.ok(!preferences(s,{enabled:false,version:2}));
    assert.deepEqual(tendencies(base(),config),{});
    for (let i=0;i<7;i++) learnStyle(s,config,'Дальше');
    assert.equal(tendencies(s,config).brisk,true);
});

test('disabling adaptation stops the extra penalty for skipped tasks', () => {
    const s=base();
    s.turn=8;
    s.play={turn:7, task:{kind:'search'},pacing:{missed:2}};
    const enabled=structuredClone(s);
    scenePlay(s,{},'',[],false);
    scenePlay(enabled,{},'',[],true);
    assert.equal(s.play.pacing.missed,0);
    assert.equal(enabled.play.pacing.missed,3);
});

test('an observed closure wins over a stale offer only at the matching shop', () => {
    const s = observe(base(),'Кафе','Кафе закрыто на ночь.');
    s.shop = { place:'Кафе', location:s.location, turn:s.turn, available:true, items:[{name_ru:'Чай',price:1}] };
    s.money = 2;
    assert.equal(E.localShop(s).available,false);
    assert.equal(E.purchase(s,0,'Игрок'),null);
    assert.equal(s.money,2);
    s.shop.place = 'Киоск';
    assert.equal(E.localShop(s).available,true);
    s.shop.validUntil = s.places[0].until;
    s.time = '2026-05-02T08:00';
    assert.equal(E.localShop(s),null);
});
