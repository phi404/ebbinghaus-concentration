// Dependency-free tests for the game logic, using a small DOM and timer double.
// Browser rendering and actual pointer/keyboard interactions are outside this test.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');

const html = readFileSync(join(__dirname, '..', 'index.html'), 'utf8');
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];

function harness() {
  let time = 0, serial = 0;
  const timers = new Map();
  const elements = new Map();
  const element = () => ({
    value: '', dataset: {}, style: { setProperty() {} }, children: [], attributes: {},
    classList: { toggle() {} }, checked: false, hidden: false, disabled: false,
    parentElement: { clientWidth: 1044 }, listeners: {},
    setAttribute(k,v) { this.attributes[k] = v; },
    removeAttribute(k) { delete this.attributes[k]; },
    addEventListener(k,f) { this.listeners[k] = f; },
    append(item) { this.children.push(item); },
    replaceChildren(fragment) { this.children = fragment.children; },
    focus() {}, select() {}
  });
  const get = id => {
    if (!elements.has(id)) elements.set(id, element());
    return elements.get(id);
  };
  get('count').value = '13';
  get('unit-pairs').checked = true;
  const context = vm.createContext({
    document: { getElementById: get, createElement: element, createDocumentFragment: element },
    matchMedia: () => ({ matches: false }),
    window: { addEventListener() {} },
    performance: { now: () => time },
    ResizeObserver: class { observe() {} },
    setInterval: () => ++serial,
    clearInterval() {},
    setTimeout: (f, ms) => { const id = ++serial; timers.set(id, [f, time+ms]); return id; },
    clearTimeout: id => timers.delete(id)
  });
  vm.runInContext(script, context);
  const run = source => vm.runInContext(source, context);
  const tick = ms => {
    time += ms;
    for (const [id, [f, deadline]] of timers) {
      if (deadline <= time) { timers.delete(id); f(); }
    }
  };
  return { get, run, tick };
}

test('inventory has 2,299 distinct syllables and every sound combination', () => {
  const { run } = harness();
  assert.equal(run('syllables.length'), 2299);
  assert.equal(run('new Set(syllables).size'), 2299);
  assert.equal(run('onsets.length * vowels.length * codas.length'), 2299);
  assert.equal(run('syllables[0]'), 'baf');
  assert.equal(run('syllables.at(-1)'), 'žeusch');
});

test('all presets, both count interpretations and maximum deck', () => {
  const { run } = harness();
  const counts = [...html.matchAll(/data-count="(\d+)"/g)].map(m => Number(m[1]));
  for (const n of counts) {
    assert.equal(run(`parseCount("${n}", "pairs")`), n);
    assert.equal(run(`parseCount("${n}", "cards")`), n % 2 ? null : n / 2);
    for (const p of new Set([n, ...(n % 2 ? [] : [n / 2])])) {
      assert.equal(run(`(() => {
        const deck = makeDeck(${p});
        const counts = new Map();
        for (const value of deck) counts.set(value, (counts.get(value) || 0) + 1);
        return deck.length === ${p * 2} && counts.size === ${p} && [...counts.values()].every(n => n === 2);
      })()`), true);
    }
  }
  assert.equal(run('parseCount("4598", "cards")'), 2299);
  assert.equal(run('parseCount("2", "cards")'), 1);
  for (const value of ['', '0', '-1', '2.5', '4599', '4600', 'NaN']) {
    assert.equal(run(`parseCount(${JSON.stringify(value)}, "cards")`), null);
  }
  assert.equal(run('parseCount("2300", "pairs")'), null);
  assert.throws(() => run('makeDeck(2300)'), /Invalid pair count/);
});

test('first reveal, repeat click, mismatch, lockout, match and completion', () => {
  const { run, get, tick } = harness();
  assert.equal(run('game.deck.length'), 26);
  run('newGame(2)');
  const a = 0;
  const b = run('game.deck.findIndex(s => s !== game.deck[0])');
  const c = run('game.deck.findIndex((s,i) => s === game.deck[0] && i !== 0)');
  const d = [0, 1, 2, 3].find(i => ![a,b,c].includes(i));
  run(`reveal(${a}); reveal(${a})`);
  assert.equal(run('game.open.length'), 1);
  assert.equal(run('game.turns'), 0);
  run(`reveal(${b}); reveal(${c})`);
  assert.equal(run('game.open.length'), 2);
  assert.equal(run('game.busy'), true);
  assert.equal(run('game.turns'), 1);
  tick(749);
  assert.equal(run('game.busy'), true);
  tick(1);
  assert.equal(run('game.open.length'), 0);
  assert.equal(run('game.busy'), false);
  run(`reveal(${a}); reveal(${c}); reveal(${a})`);
  assert.equal(run('game.found'), 1);
  assert.equal(run('game.matched.size'), 2);
  assert.equal(get('matches').textContent, '1');
  tick(1200);
  run(`reveal(${b}); reveal(${d})`);
  assert.equal(run('game.found'), 2);
  assert.equal(run('game.turns'), 3);
  assert.equal(get('completion').hidden, false);
  assert.equal(get('elapsed').textContent, '00:01');
  run('newGame(1)');
  assert.equal(get('completion').hidden, true);
  assert.equal(get('turns').textContent, '0');
  assert.equal(get('elapsed').textContent, '00:00');
});

test('starting a new game cancels the old mismatch timer', () => {
  const { run, tick } = harness();
  run('newGame(2); reveal(0); reveal(game.deck.findIndex(s => s !== game.deck[0]))');
  assert.equal(run('game.busy'), true);
  run('newGame(1); reveal(0)');
  tick(1000);
  assert.equal(run('game.open.length'), 1);
  assert.equal(run('game.cards[0].dataset.state'), 'open');
  assert.equal(run('game.cards[1].dataset.state'), 'closed');
});
