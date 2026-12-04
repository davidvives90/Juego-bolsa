const test = require('node:test');
const assert = require('node:assert');
const E = require('../www/js/engine.js');
const Bots = require('../www/js/bots.js');

const mk = (extra = {}) => E.createGame({ cardLimit: 25, ...extra }, [{ name: 'Ana' }, { name: 'Bot', isBot: true }], 42, 0);

test('estado inicial', () => {
  const s = mk();
  assert.equal(s.players[0].cash, 3000);
  assert.ok(s.companies.every((c) => c.price === 1000));
  assert.equal(s.companies.length, 6);
});

test('compra y venta al precio del tablero', () => {
  const s = mk();
  E.buy(s, 0, 2, 2);
  assert.equal(s.players[0].cash, 1000);
  assert.throws(() => E.buy(s, 0, 2, 2));
  E.sell(s, 0, 2, 1);
  assert.equal(s.players[0].cash, 2000);
  assert.throws(() => E.buy(s, 1, 0, 1), /turno/);
});

test('techo: x2 en 2.500 cobra 2.500 por acción', () => {
  const s = mk();
  s.companies[0].price = 2500;
  s.players[0].shares[0] = 100;
  E.applyEffects(s, { effects: [{ target: 0, op: 'mul', value: 2 }] });
  assert.equal(s.companies[0].price, 2500);
  assert.equal(s.players[0].cash, 3000 + 2500 * 100);
});

test('techo: sobrepasar desde 2.300 con +500 cobra 300 por acción', () => {
  const s = mk();
  s.companies[1].price = 2300;
  s.players[0].shares[1] = 3;
  E.applyEffects(s, { effects: [{ target: 1, op: 'add', value: 500 }] });
  assert.equal(s.companies[1].price, 2500);
  assert.equal(s.players[0].cash, 3900);
});

test('suelo: paga la bajada con tope 500', () => {
  const s = mk();
  s.companies[0].price = 100;
  s.players[0].shares[0] = 2;
  E.applyEffects(s, { effects: [{ target: 0, op: 'add', value: -1000 }] });
  assert.equal(s.companies[0].price, 100);
  assert.equal(s.players[0].cash, 2000);
});

test('suelo: tope 1000 configurable', () => {
  const s = mk({ floorCap: 1000 });
  s.companies[0].price = 100;
  s.players[0].shares[0] = 2;
  E.applyEffects(s, { effects: [{ target: 0, op: 'add', value: -1000 }] });
  assert.equal(s.players[0].cash, 1000);
});

test('suelo (regla antigua): si no puede pagar, paga lo que tiene y pierde esas acciones', () => {
  const s = mk({ floorRule: 'lose' });
  s.companies[0].price = 100;
  s.players[0].shares[0] = 10;
  s.players[0].shares[1] = 1;
  s.players[0].cash = 1000;
  E.applyEffects(s, { effects: [{ target: 0, op: 'add', value: -500 }] });
  assert.equal(s.players[0].cash, 0);
  assert.equal(s.players[0].shares[0], 0);
  assert.equal(s.players[0].shares[1], 1);
});

test('suelo: venta forzosa de las acciones justas para cubrir la deuda', () => {
  const s = mk();
  s.companies[0].price = 100;
  s.players[0].shares[0] = 10;
  s.players[0].cash = 1000;
  E.applyEffects(s, { effects: [{ target: 0, op: 'add', value: -500 }] });
  // debe 10*500 = 5000; vende k = ceil(4000/600) = 7 a 100 -> se queda 3 y paga 1500
  assert.equal(s.players[0].shares[0], 3);
  assert.equal(s.players[0].cash, 1000 + 700 - 1500);
});

test('modo rondas termina tras la carta de fin de la última ronda', () => {
  const s = E.createGame({ mode: 'rounds', roundLimit: 3 }, [{ name: 'A' }, { name: 'B' }, { name: 'C' }], 7, 0);
  let n = 0, last;
  while (s.phase !== 'ended') {
    last = E.endTurn(s, 0);
    if (last.needsChoice) last = E.resolveChoice(s, Bots.choosePicks(s, s.current), 0);
    n++;
  }
  assert.equal(n, 9);
  assert.ok(last.roundCard);
});

test('todas las cartas de tirada mueven al menos 3 acciones', () => {
  for (const [i, card] of E.Cards.TURN_CARDS.entries()) {
    const s = mk();
    // precios variados para que highest/lowest sean distintos
    s.companies.forEach((c, k) => (c.price = 600 + k * 200));
    const picks = {};
    const free = [0, 1, 2, 3, 4, 5].filter((i) => !E.fixedTargets(card).includes(i));
    (card.choices || []).forEach((c, k) => (picks[c.key] = free[k]));
    const events = E.applyEffects(s, card, picks);
    const moved = new Set(events.filter((e) => e.type === 'move').map((e) => e.ci));
    assert.ok(moved.size >= 3, `carta ${i} ${card.title} mueve ${moved.size}`);
  }
});

test('partida completa con bots termina y es coherente', () => {
  for (let seed = 1; seed <= 30; seed++) {
    const s = E.createGame({ cardLimit: 40 }, [
      { name: 'A', isBot: true, level: 'normal' }, { name: 'B', isBot: true, level: 'facil' },
      { name: 'C', isBot: true, level: 'normal' }, { name: 'D', isBot: true, level: 'normal' },
    ], seed, 0);
    let guard = 0;
    while (s.phase !== 'ended' && guard++ < 1000) {
      Bots.playTrades(s);
      let r = E.endTurn(s, 0);
      if (r.needsChoice) r = E.resolveChoice(s, Bots.choosePicks(s, s.current), 0);
    }
    assert.equal(s.phase, 'ended');
    assert.equal(s.cardsDrawn, 40);
    assert.equal(s.round, 11);
    for (const p of s.players) {
      assert.ok(p.cash >= 0, 'efectivo negativo');
      assert.ok(p.shares.every((q) => q >= 0 && Number.isInteger(q)));
    }
    for (const c of s.companies) assert.ok(c.price >= 100 && c.price <= 2500 && c.price % 100 === 0);
  }
});

test('modo tiempo termina al cerrar la ronda en la que se acaba el tiempo', () => {
  const s = E.createGame({ mode: 'time', timeLimitMin: 1 }, [{ name: 'A' }, { name: 'B' }], 1, 0);
  const turn = (now) => { const r = E.endTurn(s, now); if (r.needsChoice) E.resolveChoice(s, Bots.choosePicks(s, s.current), now); };
  turn(1000); turn(1000);
  assert.notEqual(s.phase, 'ended');
  turn(61000);
  assert.notEqual(s.phase, 'ended'); // falta el turno de B
  turn(61000);
  assert.equal(s.phase, 'ended');
});

test('resumen de ronda con lo que hizo cada jugador', () => {
  const s = E.createGame({ mode: 'rounds', roundLimit: 5 }, [{ name: 'A' }, { name: 'B' }], 3, 0);
  E.buy(s, 0, 1, 2);
  let r = E.endTurn(s, 0);
  if (r.needsChoice) r = E.resolveChoice(s, Bots.choosePicks(s, s.current), 0);
  assert.deepEqual(r.ops, [{ ci: 1, net: 2 }]);
  r = E.endTurn(s, 0);
  if (r.needsChoice) r = E.resolveChoice(s, Bots.choosePicks(s, s.current), 0);
  assert.ok(r.roundSummary);
  assert.equal(r.roundSummary.feed.length, 2);
  assert.ok(r.roundSummary.start.every((p) => p === 1000));
  assert.deepEqual(r.roundSummary.end, s.companies.map((c) => c.price));
});
