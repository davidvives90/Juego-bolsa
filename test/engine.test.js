const test = require('node:test');
const assert = require('node:assert');
const E = require('../www/js/engine.js');
const Bots = require('../www/js/bots.js');

const mk = (extra = {}) => E.createGame({ cardLimit: 25, ...extra }, [{ name: 'Ana' }, { name: 'Bot', isBot: true }], 42, 0);

// Juega la carta del turno (eligiendo como un bot si hace falta) y deja al jugador en fase de compra.
function reveal(s) {
  E.startTurn(s);
  const card = E.currentCard(s);
  return E.playCard(s, card.choices ? Bots.choosePicks(s, s.current) : null);
}
function fullTurn(s, now = 0, trade = false) {
  if (trade) Bots.playTrades(s);
  reveal(s);
  return E.endTurn(s, now);
}

test('estado inicial', () => {
  const s = mk();
  assert.equal(s.players[0].cash, 3000);
  assert.ok(s.companies.every((c) => c.price === 1000));
  assert.equal(s.companies.length, 6);
  assert.equal(s.phase, 'trade');
});

test('número de empresas de 4 a 10', () => {
  for (const n of [4, 5, 6, 7, 8, 9, 10]) {
    const s = E.createGame({ numCompanies: n }, [{ name: 'A' }, { name: 'B' }], n, 0);
    assert.equal(s.companies.length, n);
    assert.equal(s.players[0].shares.length, n);
    assert.equal(new Set(s.companies.map((c) => c.color)).size, n, 'colores distintos');
    for (const entry of s.turnDeck) {
      const card = E.concretize(E.Cards.TURN_CARDS[entry.idx], entry.map);
      for (const e of card.effects) if (typeof e.target === 'number') assert.ok(e.target < n);
    }
  }
});

test('orden del turno: comprar/vender -> girar carta -> elegir', () => {
  const s = mk();
  assert.equal(s.phase, 'trade');
  E.buy(s, 0, 2, 2);
  assert.equal(s.players[0].cash, 1000);
  assert.throws(() => E.buy(s, 1, 0, 1), /turno/);
  E.startTurn(s);
  assert.equal(s.phase, 'card');
  assert.throws(() => E.buy(s, 0, 2, 1), /turno/);
  const card = E.currentCard(s);
  E.playCard(s, card.choices ? Bots.choosePicks(s, 0) : null);
  assert.equal(s.phase, 'played');
  assert.throws(() => E.sell(s, 0, 2, 1), /turno/);
  const r = E.endTurn(s, 0);
  assert.deepEqual(r.ops, [{ ci: 2, net: 2 }]);
  assert.equal(s.current, 1);
  assert.equal(s.phase, 'trade');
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

test('½ redondea a la baja: 1.500 -> 700', () => {
  const s = mk();
  s.companies[0].price = 1500;
  E.applyEffects(s, { effects: [{ target: 0, op: 'div', value: 2 }] });
  assert.equal(s.companies[0].price, 700);
});

test('"tres puntos": sube una y bajan todas las demás', () => {
  const s = mk();
  E.applyEffects(s, { effects: [{ target: 2, op: 'add', value: 1000 }, { target: 'others', op: 'add', value: -200 }] });
  assert.deepEqual(s.companies.map((c) => c.price), [800, 800, 2000, 800, 800, 800]);
  const s2 = mk();
  const card = { choices: [{ key: 'a' }], effects: [{ target: { choose: 'a' }, op: 'add', value: 800 }, { target: 'others', op: 'add', value: -200 }] };
  E.applyEffects(s2, card, { a: 4 });
  assert.deepEqual(s2.companies.map((c) => c.price), [800, 800, 800, 800, 1800, 800]);
});

test('suelo: por defecto se pagan 200 por acción y el jugador se queda las acciones si elige pagar', () => {
  const s = mk();
  s.companies[0].price = 200;
  s.players[0].shares[0] = 2;
  E.applyEffects(s, { effects: [{ target: 0, op: 'add', value: -1000 }] });
  assert.equal(s.companies[0].price, 100);
  assert.equal(s.floorPending.length, 1);
  assert.equal(s.floorPending[0].debt, 400);
  const ev = E.resolveFloor(s, 0, 'pay');
  assert.equal(s.players[0].cash, 3000 - 400);
  assert.equal(s.players[0].shares[0], 2);
  assert.equal(ev[0].type, 'penalty');
});

test('suelo: precio fijo 500 o 1000', () => {
  for (const fp of [500, 1000]) {
    const s = mk({ floorPay: fp });
    s.companies[0].price = 100;
    s.players[0].shares[0] = 2;
    E.applyEffects(s, { effects: [{ target: 0, op: 'add', value: -100 }] });
    E.resolveFloor(s, 0, 'pay');
    assert.equal(s.players[0].cash, 3000 - 2 * fp);
  }
});

test('suelo: "lo que baje" (en 100 y baja 1000 -> paga 1000 por acción)', () => {
  const s = mk({ floorPay: 'drop' });
  s.companies[0].price = 100;
  s.players[0].shares[0] = 2;
  E.applyEffects(s, { effects: [{ target: 0, op: 'add', value: -1000 }] });
  E.resolveFloor(s, 0, 'pay');
  assert.equal(s.players[0].cash, 1000);
});

test('suelo: entregar las acciones no cuesta dinero (no hay doble castigo)', () => {
  const s = mk();
  s.companies[0].price = 100;
  s.players[0].shares[0] = 10;
  E.applyEffects(s, { effects: [{ target: 0, op: 'add', value: -300 }] });
  const ev = E.resolveFloor(s, 0, 'surrender');
  assert.equal(s.players[0].shares[0], 0);
  assert.equal(s.players[0].cash, 3000);
  assert.equal(ev[0].type, 'surrender');
});

test('suelo: pagar sin efectivo vende otras acciones y se queda las de la empresa', () => {
  const s = mk();
  s.companies[0].price = 100;
  s.companies[1].price = 1000;
  s.players[0].shares[0] = 10; // debe 10 * 200 = 2000
  s.players[0].shares[1] = 3;
  s.players[0].cash = 500;
  E.applyEffects(s, { effects: [{ target: 0, op: 'add', value: -300 }] });
  assert.ok(E.canPayFloor(s, s.floorPending[0]));
  E.resolveFloor(s, 0, 'pay');
  // 500 de efectivo + 2 IBE (2000) -> sobran 500
  assert.equal(s.players[0].shares[0], 10);
  assert.equal(s.players[0].shares[1], 1);
  assert.equal(s.players[0].cash, 500);
});

test('suelo: si no puede pagar, solo puede entregar las acciones', () => {
  const s = mk();
  s.companies[0].price = 100;
  s.players[0].shares[0] = 10;
  s.players[0].cash = 0;
  E.applyEffects(s, { effects: [{ target: 0, op: 'add', value: -100 }] });
  assert.ok(!E.canPayFloor(s, s.floorPending[0]));
  E.resolveFloor(s, 0, 'pay');
  assert.equal(s.players[0].cash, 0);
  assert.equal(s.players[0].shares[0], 0);
});

test('sin carta de fin de ronda', () => {
  const s = E.createGame({ roundLimit: 2, roundCards: false }, [{ name: 'A' }, { name: 'B' }], 5, 0);
  let r;
  while (s.phase !== 'ended') {
    r = fullTurn(s);
    if (r.roundEnd) { assert.ok(!r.roundCard); assert.ok(r.roundSummary); }
  }
  assert.equal(s.round, 3);
});

test('modo rondas termina tras la carta de fin de la última ronda', () => {
  const s = E.createGame({ mode: 'rounds', roundLimit: 3 }, [{ name: 'A' }, { name: 'B' }, { name: 'C' }], 7, 0);
  let n = 0, last;
  while (s.phase !== 'ended') { last = fullTurn(s); n++; }
  assert.equal(n, 9);
  assert.ok(last.roundCard);
});

test('todas las cartas de tirada mueven al menos 3 acciones (con 6 empresas)', () => {
  for (const [i, raw] of E.Cards.TURN_CARDS.entries()) {
    if (raw.attack) continue;
    const s = mk();
    s.companies.forEach((c, k) => (c.price = 600 + k * 200));
    const card = E.concretize(raw, E.randomMap(s, raw));
    const picks = {};
    const free = s.companies.map((_, k) => k).filter((k) => !E.fixedTargets(card).includes(k));
    (card.choices || []).forEach((c, k) => (picks[c.key] = free[k]));
    const events = E.applyEffects(s, card, picks);
    const moved = new Set(events.filter((e) => e.type === 'move').map((e) => e.ci));
    assert.ok(moved.size >= 3, `carta ${i} ${raw.title} mueve ${moved.size}`);
  }
});

test('partidas completas con bots (4 a 10 empresas) terminan y son coherentes', () => {
  for (let seed = 1; seed <= 21; seed++) {
    const n = 4 + (seed % 7);
    const s = E.createGame({ roundLimit: 10, numCompanies: n }, [
      { name: 'A', isBot: true, level: 'normal' }, { name: 'B', isBot: true, level: 'facil' },
      { name: 'C', isBot: true, level: 'normal' }, { name: 'D', isBot: true, level: 'normal' },
    ], seed, 0);
    let guard = 0;
    while (s.phase !== 'ended' && guard++ < 1000) fullTurn(s, 0, true);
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
  fullTurn(s, 1000); fullTurn(s, 1000);
  assert.notEqual(s.phase, 'ended');
  fullTurn(s, 61000);
  assert.notEqual(s.phase, 'ended'); // falta el turno de B
  fullTurn(s, 61000);
  assert.equal(s.phase, 'ended');
});

test('resumen de ronda con lo que hizo cada jugador', () => {
  const s = E.createGame({ mode: 'rounds', roundLimit: 5 }, [{ name: 'A' }, { name: 'B' }], 3, 0);
  const ci = 1;
  E.buy(s, 0, ci, 1);
  reveal(s);
  let r = E.endTurn(s, 0);
  assert.deepEqual(r.ops, [{ ci, net: 1 }]);
  r = fullTurn(s);
  assert.ok(r.roundSummary);
  assert.equal(r.roundSummary.feed.length, 2);
  assert.deepEqual(r.roundSummary.feed[0].ops, [{ ci, net: 1 }]);
  assert.ok(r.roundSummary.start.every((p) => p === 1000));
  assert.deepEqual(r.roundSummary.end, s.companies.map((c) => c.price));
});

test('"las más caras / baratas" no se solapan con pocas empresas', () => {
  for (const n of [4, 5, 6, 10]) {
    const s = E.createGame({ numCompanies: n, drawStarter: false }, [{ name: 'A' }, { name: 'B' }], 1, 0);
    s.companies.forEach((c, i) => (c.price = 500 + i * 200));
    const ev = E.applyEffects(s, { effects: [{ target: 'top3', op: 'add', value: 100 }, { target: 'bottom3', op: 'add', value: -100 }] });
    const moved = ev.filter((e) => e.type === 'move').map((e) => e.ci);
    assert.equal(new Set(moved).size, moved.length, `n=${n}`);
    const card = E.describe(s, { title: 't', effects: [{ target: 'top3', op: 'add', value: 700 }] }, 'round');
    assert.match(card.text, n < 6 ? /las 2 más caras suben/i : /las 3 más caras suben/i);
  }
});

test('dinero siempre en múltiplos de 100 (dividendos %, Hacienda)', () => {
  const s = mk();
  s.companies.forEach((c, i) => (c.price = 300 + i * 400));
  s.players[0].shares = [3, 2, 1, 1, 2, 3];
  s.players[0].cash = 3170 - 70; // 3100
  s.players[1].cash = 2950 + 50;
  E.applyEffects(s, { effects: [{ target: 'all', op: 'dividendPct', value: 10 }] });
  E.applyEffects(s, { effects: [{ op: 'tax', value: 10 }] });
  for (const p of s.players) assert.equal(p.cash % 100, 0, `${p.name} ${p.cash}`);
});

test('al menos el 80 % de las cartas de tirada tienen elección', () => {
  const T = E.Cards.TURN_CARDS;
  assert.ok(T.filter((c) => c.choices && c.choices.length).length / T.length >= 0.8);
});

test('información privilegiada enseña las 5 próximas cartas tal y como saldrán', () => {
  const s = E.createGame({ roundLimit: 20 }, [{ name: 'A' }, { name: 'B' }], 9, 0);
  for (let k = 0; k < 3; k++) {
    const ev = E.applyEffects(s, { effects: [{ op: 'peek', value: 5 }] });
    const peek = ev[0].cards;
    assert.equal(peek.length, 5);
    for (const expected of peek) {
      E.startTurn(s);
      const got = E.pendingCard(s);
      assert.equal(got.title, expected.title);
      assert.deepEqual(got.items.map((i) => i.ci), expected.items.map((i) => i.ci));
      const card = E.currentCard(s);
      E.playCard(s, card.choices ? Bots.choosePicks(s, s.current) : null);
      E.endTurn(s, 0);
    }
  }
});

test('sin bancarrota nadie baja de 1.000 de fortuna', () => {
  const s = E.createGame({ roundLimit: 20, bankruptcy: false, floorPay: 1000 }, [{ name: 'A' }, { name: 'B' }, { name: 'C' }], 5, 0);
  for (let k = 0; k < 60 && s.phase !== 'ended'; k++) {
    const p = s.players[s.current];
    // compra todo lo posible de la más barata para forzar ruinas
    const ci = s.companies.reduce((b, c, i) => (c.price < s.companies[b].price ? i : b), 0);
    const q = E.maxBuy(s, p.id, ci); if (q) E.buy(s, p.id, ci, q);
    E.startTurn(s);
    const card = E.currentCard(s);
    E.playCard(s, card.choices ? Bots.choosePicks(s, s.current) : null);
    E.endTurn(s, 0);
    for (const pl of s.players) assert.ok(E.wealth(s, pl) >= 1000, `${pl.name} ${E.wealth(s, pl)}`);
  }
});

test('cartas de ataque: Hacienda, demanda y OPA hostil', () => {
  const s = E.createGame({ attacks: true }, [{ name: 'A' }, { name: 'B' }], 3, 0);
  const [a, b] = s.players;
  const att = (title) => E.Cards.TURN_CARDS.find((c) => c.title === title);
  a.cash = 5000; b.cash = 10000; b.shares[2] = 10;
  E.applyEffects(s, att('Inspección de Hacienda'), { v: b.id === s.current ? a.id : b.id });
  const victim = s.players[s.current === a.id ? b.id : a.id];
  assert.ok(victim.cash % 100 === 0);
  const s2 = E.createGame({ attacks: true, drawStarter: false }, [{ name: 'A' }, { name: 'B' }], 3, 0);
  s2.players[0].cash = 5000; s2.players[1].cash = 10000;
  E.applyEffects(s2, att('Demanda judicial'), { v: 1 });
  assert.equal(s2.players[0].cash, 6000); assert.equal(s2.players[1].cash, 9000);
  s2.players[1].shares[1] = 10;
  E.applyEffects(s2, att('OPA hostil'), { v: 1 });
  assert.equal(s2.players[0].shares[1], 5); assert.equal(s2.players[1].shares[1], 5);
  assert.ok(E.eligibleTurnCards(6, true).length > E.eligibleTurnCards(6).length);
});

test('subasta: gana la puja más alta y paga', () => {
  const s = E.createGame({ drawStarter: false }, [{ name: 'A' }, { name: 'B' }], 4, 0);
  const a = E.openAuction(s);
  E.placeBid(s, 0, a.minBid); E.placeBid(s, 1, a.minBid + 500);
  const r = E.closeAuction(s);
  assert.equal(r.winner, 1);
  assert.equal(s.players[1].shares[a.ci], a.qty);
  assert.equal(s.players[1].cash, 3000 - r.amount);
});

test('ronda final doble, eventos en cadena y objetivos secretos', () => {
  const s = E.createGame({ doubleFinal: true, chains: true, goals: true, roundLimit: 6, drawStarter: false }, [{ name: 'A', isBot: true }, { name: 'B', isBot: true }], 11, 0);
  assert.ok(s.players.every((p) => p.goal && p.goal.text));
  let news = 0, end = null;
  while (s.phase !== 'ended') {
    if (s.phase === 'trade') { Bots.playTrades(s); E.startTurn(s); }
    if (s.phase === 'card') E.playCard(s, E.pendingCard(s).choices ? Bots.choosePicks(s, s.current) : null);
    if (s.phase === 'played') {
      if (s.round === 6 && s.current === 0) {
        const before = s.companies[0].price;
        const ev = E.applyEffects(JSON.parse(JSON.stringify(s)), { effects: [{ target: 0, op: 'add', value: 100 }] });
        assert.equal(ev[0].to - before, Math.min(200, 2500 - before));
      }
      const r = E.endTurn(s, 0);
      if (r.chainNews) news += r.chainNews.length;
      if (r.ended) end = r;
    }
  }
  assert.ok(news > 0);
  assert.equal(end.goals.length, 2);
  for (const g of end.goals) assert.equal(g.done, E.goalDone(s, s.players[g.pid]) || g.done);
});

test('partidas con todas las opciones y bots difíciles terminan bien', () => {
  for (let seed = 1; seed <= 6; seed++) {
    const s = E.createGame({ attacks: true, chains: true, doubleFinal: true, goals: true, bankruptcy: false, roundLimit: 8 },
      ['dificil', 'normal', 'facil'].map((l, i) => ({ name: 'B' + i, isBot: true, level: l })), seed, 0);
    while (s.phase !== 'ended') {
      if (s.phase === 'trade') { Bots.playTrades(s); E.startTurn(s); }
      if (s.phase === 'card') E.playCard(s, E.pendingCard(s).choices ? Bots.choosePicks(s, s.current) : null);
      if (s.phase === 'played') {
        const r = E.endTurn(s, 0);
        if (r.roundEnd && s.phase !== 'ended' && r.roundSummary.round % 2 === 0) {
          E.openAuction(s);
          s.players.forEach((p) => E.placeBid(s, p.id, Bots.auctionBid(s, p.id)));
          E.closeAuction(s);
        }
      }
    }
    for (const p of s.players) { assert.ok(p.cash >= 0); assert.ok(p.cash % 100 === 0, p.cash); assert.ok(p.shares.every((q) => q >= 0)); }
  }
});

test('suelo: el jugador elige qué acciones vende para pagar', () => {
  const s = mk();
  s.companies[0].price = 100; s.companies[1].price = 1000; s.companies[2].price = 500;
  s.players[0].shares[0] = 10; s.players[0].shares[1] = 3; s.players[0].shares[2] = 4;
  s.players[0].cash = 0;
  E.applyEffects(s, { effects: [{ target: 0, op: 'add', value: -300 }] }); // debe 2000
  E.resolveFloor(s, 0, 'pay', { 2: 4 }); // vende 4 de la empresa 2 (2000)
  assert.equal(s.players[0].shares[0], 10);
  assert.equal(s.players[0].shares[1], 3);
  assert.equal(s.players[0].shares[2], 0);
  assert.equal(s.players[0].cash, 0);
});

test('límite de empresas distintas por jugador', () => {
  const s = E.createGame({ maxHoldings: 2, drawStarter: false }, [{ name: 'A' }, { name: 'B' }], 1, 0);
  E.buy(s, 0, 0, 1); E.buy(s, 0, 1, 1);
  assert.equal(E.maxBuy(s, 0, 2), 0);
  assert.throws(() => E.buy(s, 0, 2, 1));
  E.buy(s, 0, 1, 1); // más de una que ya tiene: sí
  E.sell(s, 0, 0, 1);
  E.buy(s, 0, 2, 1); // al vender una, queda hueco
  assert.equal(s.players[0].shares.filter((q) => q > 0).length, 2);
  // bots respetan el límite durante una partida entera
  const g = E.createGame({ maxHoldings: 1, roundLimit: 5 }, [{ name: 'X', isBot: true }, { name: 'Y', isBot: true, level: 'dificil' }], 3, 0);
  while (g.phase !== 'ended') {
    if (g.phase === 'trade') { Bots.playTrades(g); for (const p of g.players) assert.ok(p.shares.filter((q) => q > 0).length <= 1); E.startTurn(g); }
    if (g.phase === 'card') E.playCard(g, E.pendingCard(g).choices ? Bots.choosePicks(g, g.current) : null);
    if (g.phase === 'played') E.endTurn(g, 0);
  }
});

const playAll = (g) => {
  while (g.phase !== 'ended') {
    if (g.phase === 'trade') { Bots.playTrades(g); E.startTurn(g); }
    if (g.phase === 'card') E.playCard(g, E.pendingCard(g).choices ? Bots.choosePicks(g, g.current) : null);
    if (g.phase === 'played') E.endTurn(g, 0);
  }
};

test('10 empresas agrupadas por sector, con noticias de sector', () => {
  const g = E.createGame({ numCompanies: 10, sectors: true, roundLimit: 12, chains: true, attacks: true }, [{ name: 'X', isBot: true }, { name: 'Y', isBot: true, level: 'dificil' }, { name: 'Z', isBot: true }], 7, 0);
  assert.equal(g.companies.length, 10);
  assert.equal(new Set(g.companies.map((c) => c.short)).size, 10);
  // agrupadas: cada sector aparece en un bloque seguido
  const secs = g.companies.map((c) => c.sector);
  const blocks = secs.filter((x, i) => i === 0 || secs[i - 1] !== x);
  assert.equal(blocks.length, new Set(secs).size);
  let news = 0, chained = 0;
  while (g.phase !== 'ended') {
    if (g.phase === 'trade') { Bots.playTrades(g); E.startTurn(g); }
    if (g.phase === 'card') E.playCard(g, E.pendingCard(g).choices ? Bots.choosePicks(g, g.current) : null);
    if (g.phase === 'played') {
      const r = E.endTurn(g, 0);
      if (r.sectorNews) { news += r.sectorNews.filter((x) => x.kind === 'news').length; chained += r.sectorNews.filter((x) => x.kind === 'chain').length; }
    }
    for (const c of g.companies) assert.ok(c.price >= 100 && c.price <= 2500);
  }
  assert.ok(news >= 3, 'salen noticias de sector');
  assert.ok(chained >= 1, 'hay noticias en cadena');
  assert.equal(g.wealthHistory.length, 13);
});

test('noticia de sector mueve a todas las empresas del sector', () => {
  const g = E.createGame({ numCompanies: 10, sectors: true }, [{ name: 'A' }, { name: 'B' }], 3, 0);
  const before = g.companies.map((c) => c.price);
  const ev = [];
  let out = [];
  for (let k = 0; k < 20 && !out.length; k++) out = E.runSectorNews(g, ev);
  const n = out[0];
  assert.ok(n.cis.length >= 1);
  for (const ci of n.cis) assert.equal(g.companies[ci].sector, n.sector);
  for (const ci of n.cis) assert.notEqual(g.companies[ci].price, before[ci]);
});

test('préstamos: pedir, intereses por ronda y devolver', () => {
  const g = E.createGame({ loans: true, drawStarter: false, roundCards: false }, [{ name: 'A' }, { name: 'B' }], 5, 0);
  const w0 = E.wealth(g, g.players[0]);
  assert.equal(E.maxLoan(g, 0), 3000);
  E.borrow(g, 0, 2000);
  assert.equal(g.players[0].cash, 5000);
  assert.equal(g.players[0].debt, 2000);
  assert.equal(E.wealth(g, g.players[0]), w0, 'pedir prestado no cambia la fortuna');
  assert.throws(() => E.borrow(g, 0, 2000));
  E.repay(g, 0, 500);
  assert.equal(g.players[0].debt, 1500);
  const noLoans = E.createGame({}, [{ name: 'A' }, { name: 'B' }], 5, 0);
  assert.throws(() => E.borrow(noLoans, noLoans.current, 100));
  // fin de ronda: 10 % de interés
  E.startTurn(g); E.playCard(g, E.pendingCard(g).choices ? Bots.choosePicks(g, g.current) : null); E.endTurn(g, 0);
  E.startTurn(g); E.playCard(g, E.pendingCard(g).choices ? Bots.choosePicks(g, g.current) : null);
  const cash = g.players[0].cash;
  const r = E.endTurn(g, 0);
  const it = r.roundEvents.find((e) => e.type === 'interest');
  assert.equal(it.amount, 200);
  assert.equal(g.players[0].cash, cash - 200);
  // partida entera con préstamos sin romper nada
  const g2 = E.createGame({ loans: true, roundLimit: 6 }, [{ name: 'X', isBot: true }, { name: 'Y', isBot: true }], 9, 0);
  g2.players.forEach((p) => { p.debt = 2000; p.cash += 2000; });
  playAll(g2);
  for (const p of g2.players) assert.ok(p.debt >= 2000);
});

test('estadísticas de dividendos y pagos', () => {
  const g = E.createGame({ roundLimit: 15, loans: true, attacks: true }, [{ name: 'X', isBot: true }, { name: 'Y', isBot: true, level: 'dificil' }, { name: 'Z', isBot: true }], 11, 0);
  let div = 0, paid = 0;
  const count = (evs) => (evs || []).forEach((e) => { if (e.type === 'dividend') div += e.amount; if (e.type === 'penalty') paid += e.amount; });
  while (g.phase !== 'ended') {
    if (g.phase === 'trade') { Bots.playTrades(g); E.startTurn(g); }
    if (g.phase === 'card') { const r = E.playCard(g, E.pendingCard(g).choices ? Bots.choosePicks(g, g.current) : null); count(r.turnEvents); }
    if (g.phase === 'played') { const r = E.endTurn(g, 0); count(r.roundEvents); }
  }
  assert.ok(g.stats.div && g.stats.div.total > 0);
  assert.equal(g.stats.div.total, div);
  const sumPl = Object.values(g.stats.div.byPl).reduce((a, b) => a + b, 0);
  const sumCo = Object.values(g.stats.div.byCo).reduce((a, b) => a + b, 0);
  assert.equal(sumPl, div); assert.equal(sumCo, div);
});
