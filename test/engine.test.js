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

test('suelo: si no puede pagar, paga lo que tiene y pierde esas acciones', () => {
  const s = mk();
  s.companies[0].price = 100;
  s.players[0].shares[0] = 10;
  s.players[0].shares[1] = 1;
  s.players[0].cash = 1000;
  E.applyEffects(s, { effects: [{ target: 0, op: 'add', value: -500 }] });
  assert.equal(s.players[0].cash, 0);
  assert.equal(s.players[0].shares[0], 0);
  assert.equal(s.players[0].shares[1], 1);
});

test('todas las cartas de tirada mueven al menos 3 acciones', () => {
  for (const [i, card] of E.Cards.TURN_CARDS.entries()) {
    const s = mk();
    // precios variados para que highest/lowest sean distintos
    s.companies.forEach((c, k) => (c.price = 600 + k * 200));
    const picks = {};
    (card.choices || []).forEach((c, k) => (picks[c.key] = k));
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

test('modo tiempo termina al pasar el tiempo', () => {
  const s = E.createGame({ mode: 'time', timeLimitMin: 1 }, [{ name: 'A' }, { name: 'B' }], 1, 0);
  let r = E.endTurn(s, 1000);
  if (r.needsChoice) r = E.resolveChoice(s, Bots.choosePicks(s, s.current), 1000);
  assert.notEqual(s.phase, 'ended');
  r = E.endTurn(s, 61000);
  if (r.needsChoice) r = E.resolveChoice(s, Bots.choosePicks(s, s.current), 61000);
  assert.equal(s.phase, 'ended');
});
