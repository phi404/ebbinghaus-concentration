// Dependency-free tests. Extract the pure game core from the standalone HTML.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');
const html=readFileSync(join(__dirname,'..','index.html'),'utf8');
const script=html.match(/<script>([\s\S]*?)<\/script>/)[1];
const core=script.split('// End game core.')[0];
const ctx=vm.createContext({});
vm.runInContext(core,ctx);
const evalCore=source=>vm.runInContext(source,ctx);
const run=source=>JSON.parse(evalCore('JSON.stringify('+source+')'));
const game=(pairs,names=['A','B'])=>evalCore(`var g=createRound({pairs:${pairs},names:${JSON.stringify(names)},delay:1000});`);
const state=()=>run('({turn:g.turn,found:g.found,turns:g.turns,busy:g.busy,finished:g.finished,open:g.open,scores:g.players.map(p=>p.score)})');
const choose=i=>run(`chooseCard(g,${i})`);
const settle=()=>run('settleMismatch(g)');
const deck=()=>run('g.deck');

test('complete syllable inventory',()=>{
  assert.equal(evalCore('syllables.length'),2299);
  assert.equal(evalCore('new Set(syllables).size'),2299);
  assert.equal(evalCore('onsets.length*vowels.length*codas.length'),2299);
  assert.equal(evalCore('syllables[0]'),'baf');
  assert.equal(evalCore('syllables.at(-1)'),'žeusch');
});
test('presets, both count interpretations, unique paired cards and limits',()=>{
  const counts=[...html.matchAll(/data-count="(\d+)"/g)].map(m=>Number(m[1]));
  for(const n of counts){
    assert.equal(evalCore(`parseCount("${n}","pairs")`),n);
    assert.equal(evalCore(`parseCount("${n}","cards")`),n%2?null:n/2);
    for(const pairs of new Set([n,...(n%2?[]:[n/2])])){
      game(pairs,['A']);const d=deck(),counts=new Map();
      d.forEach(s=>counts.set(s,(counts.get(s)||0)+1));
      assert.equal(d.length,pairs*2);assert.equal(counts.size,pairs);assert.ok([...counts.values()].every(n=>n===2));
    }
  }
  assert.equal(evalCore('parseCount("4598","cards")'),2299);
  for(const value of ['', '0','-1','2.5','4599','4600','NaN']) assert.equal(evalCore(`parseCount(${JSON.stringify(value)},"cards")`),null);
  assert.equal(evalCore('parseCount("2300","pairs")'),null);
  assert.throws(()=>evalCore('makeDeck(2300)'),/Invalid pair count/);
});
test('match retains turn, mismatch waits and passes turn',()=>{
  game(3);const d=deck(),a=0,b=d.findIndex(s=>s!==d[0]),c=d.findIndex((s,i)=>s===d[0]&&i!==a);
  assert.equal(choose(a).type,'first');assert.equal(choose(a).type,'ignored');
  assert.equal(choose(b).type,'miss');assert.equal(state().turn,0);assert.equal(state().busy,true);
  assert.equal(choose(c).type,'ignored');assert.deepEqual(settle(),[a,b]);
  assert.equal(state().turn,1);assert.equal(state().turns,1);
  assert.equal(choose(a).type,'first');assert.equal(choose(c).type,'match');
  assert.equal(state().turn,1);assert.deepEqual(state().scores,[0,1]);assert.equal(choose(a).type,'ignored');
});
test('single player, complete round, and score total',()=>{
  game(2,['A']);const d=deck(),a=0,b=d.findIndex(s=>s!==d[0]);
  choose(a);choose(b);settle();assert.equal(state().turn,0);
  const groups=[...new Set(d)].map(s=>d.map((x,i)=>x===s?i:-1).filter(i=>i>=0));
  for(const [i,j] of groups){choose(i);choose(j)}
  assert.deepEqual(state(),{turn:0,found:2,turns:3,busy:false,finished:true,open:[],scores:[2]});
  assert.equal(choose(a).type,'ignored');
});
test('eight players, wraparound turn and shared ranks',()=>{
  game(2,Array.from({length:8},(_,i)=>'P'+i));const d=deck(),b=d.findIndex(s=>s!==d[0]);
  for(let i=0;i<8;i++){choose(0);choose(b);settle();assert.equal(state().turn,(i+1)%8)}
  assert.deepEqual(run('rankings([{name:"A",score:1},{name:"B",score:3},{name:"C",score:3},{name:"D",score:0}]).map(p=>[p.name,p.rank])'),[['B',1],['C',1],['A',3],['D',4]]);
});
test('new games are independent and never mutate player names',()=>{
  game(2);evalCore('var old=g');choose(0);game(1,['C']);
  assert.equal(evalCore('old.open.length'),1);
  assert.deepEqual(state(),{turn:0,found:0,turns:0,busy:false,finished:false,open:[],scores:[0]});
  assert.equal(evalCore('g.config.names[0]'),'C');
});
test('script parses',()=>{assert.doesNotThrow(()=>new vm.Script(script))});

function uiHarness(){
  let now=0,sequence=0;const timers=new Map(),elements=new Map(),dialogs=[];
  function el(){
    return {value:"",dataset:{},style:{setProperty(){}},children:[],attrs:{},listeners:{},hidden:false,checked:false,open:false,disabled:false,clientWidth:1000,offsetLeft:0,offsetWidth:100,scrollLeft:0,
      classList:{toggle(){}},addEventListener(k,f){(this.listeners[k]??=[]).push(f)},emit(k,e={}){for(const f of this.listeners[k]||[])f(e)},append(...children){this.children.push(...children)},replaceChildren(...items){this.children=items.flatMap(v=>v.isFragment?v.children:[v])},
      setAttribute(k,v){this.attrs[k]=v},removeAttribute(k){delete this.attrs[k]},focus(){},select(){},showModal(){this.open=true},close(){this.open=false;this.emit("close")},contains(){return false},querySelector(){return el()}};
  }
  const get=id=>{if(!elements.has(id))elements.set(id,el());return elements.get(id)};
  for(const id of ['about-dialog','result-dialog','confirm-dialog'])dialogs.push(get(id));
  get('count').value='13';get('unit-pairs').checked=true;get('player-count').value='1';get('delay').value='1000';
  const doc={getElementById:get,createElement:el,createDocumentFragment:()=>Object.assign(el(),{isFragment:true}),querySelectorAll:q=>q==='dialog'?dialogs:[],querySelector:q=>q==='dialog[open]'?(dialogs.find(d=>d.open)||null):null,addEventListener(){}};
  const ctx=vm.createContext({document:doc,window:{scrollY:0,scrollTo(){},addEventListener(){}},requestAnimationFrame:f=>f(),matchMedia:()=>({matches:false}),performance:{now:()=>now},
    setTimeout:(f,ms)=>{let id=++sequence;timers.set(id,{f,at:now+ms});return id},clearTimeout:id=>timers.delete(id),setInterval:()=>++sequence,clearInterval(){}});
  vm.runInContext(script,ctx);
  return {get,run:s=>vm.runInContext(s,ctx),tick:ms=>{now+=ms;for(const [id,t] of timers)if(t.at<=now){timers.delete(id);t.f()}}};
}
test('UI integration: settings, multiple players, resume, cancellation, restart, results',()=>{
  const {get,run,tick}=uiHarness();
  assert.equal(run('game'),null);
  get('player-count').value='2';get('player-count').emit('change');
  assert.equal(get('player-names').children.length,2);
  get('count').value='2';get('settings').emit('submit',{preventDefault(){}});
  assert.equal(get('settings-view').hidden,true);assert.equal(get('game-view').hidden,false);
  assert.equal(run('game.deck.length'),4);assert.equal(run('game.players.length'),2);
  const b=run('game.deck.findIndex(s=>s!==game.deck[0])');
  run('reveal(0)');tick(400);run(`reveal(${b})`);
  assert.equal(run('game.busy'),true);
  tick(1000);assert.equal(run('game.turn'),1);
  get('menu-settings').emit('click');assert.equal(get('settings-view').hidden,false);
  assert.equal(run('clock.since'),null);const previous=run('elapsed()');tick(2000);assert.equal(run('elapsed()'),previous);
  get('resume').emit('click');assert.equal(get('game-view').hidden,false);assert.equal(run('game.turn'),1);assert.notEqual(run('clock.since'),null);
  get('menu-about').emit('click');assert.equal(get('about-dialog').open,true);assert.equal(run('clock.since'),null);
  get('about-dialog').close();assert.notEqual(run('clock.since'),null);
  get('menu-restart').emit('click');assert.equal(get('confirm-dialog').open,true);get('confirm-dialog').close();assert.equal(run('game.turn'),1);
  run('reveal(0); reveal(game.deck.findIndex((v,i)=>v===game.deck[0]&&i!==0))');
  assert.equal(run('game.players[1].score'),1);
  run('const rest=game.deck.map((_,i)=>i).filter(i=>!game.matched.has(i)); reveal(rest[0]); reveal(rest[1])');
  assert.equal(run('game.finished'),true);assert.equal(get('result-dialog').open,true);assert.match(get('result-summary').textContent,/プレイヤー2/);
  get('replay').emit('click');assert.equal(run('game.found'),0);assert.equal(run('game.turn'),0);
});
test('UI integration: new game cancels pending mismatch timer',()=>{
  const {run,get,tick}=uiHarness();
  get('count').value='2';get('settings').emit('submit',{preventDefault(){}});
  run('reveal(0);reveal(game.deck.findIndex(s=>s!==game.deck[0]))');
  get('menu-restart').emit('click');get('confirm-start').emit('click');
  run('reveal(0)');tick(1500);
  assert.equal(run('game.open.length'),1);
  assert.equal(run('game.busy'),false);
});
