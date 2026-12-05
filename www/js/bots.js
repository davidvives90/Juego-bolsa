/* Bots del juego de bolsa.
 *  - 'facil': compra y vende con bastante azar.
 *  - 'normal': estima cuánto puede ganar o perder cada acción con las cartas posibles
 *              (incluidos cobros en 2.500 y penalizaciones en 100) y elige con eso.
 */
(function (root) {
  const isNode = typeof module !== 'undefined' && module.exports;
  const E = isNode ? require('./engine.js') : root.BolsaEngine;
  const Cards = E.Cards;

  const clone = (o) => JSON.parse(JSON.stringify(o));

  // Cambio esperado por acción (precio + cobros − pagos) si sale una carta concreta.
  function perShareDelta(state, card, picks) {
    const sim = clone(state);
    sim.players = [{ id: 0, name: 'sim', cash: 1e12, shares: sim.companies.map(() => 1) }];
    const before = sim.companies.map((c) => c.price);
    sim.floorPending = [];
    const events = E.applyEffects(sim, card, picks);
    const delta = sim.companies.map((c, i) => c.price - before[i]);
    for (const ev of events) {
      if (ev.type === 'payout' || ev.type === 'dividend') delta[ev.ci] += ev.perShare;
    }
    // En el suelo se elige lo que menos cuesta: pagar o entregar la acción (que vale 100)
    for (const f of sim.floorPending || []) delta[f.ci] -= Math.min(f.perShare, sim.companies[f.ci].price);
    sim.floorPending = [];
    return delta;
  }

  function randomPicks(state, card) {
    const fixed = E.fixedTargets(card);
    const pool = state.companies.map((_, i) => i).filter((i) => !fixed.includes(i));
    const picks = {};
    for (const c of card.choices) {
      const j = Math.floor(E.nextRandom(state) * pool.length);
      picks[c.key] = pool.splice(j, 1)[0];
    }
    return picks;
  }

  function expectedDeltas(state, hard) {
    const n = state.companies.length;
    const avgOf = (cards) => {
      const sum = new Array(n).fill(0);
      let count = 0;
      const rngBackup = state.rng;
      for (const card of cards) {
        const samples = card.choices ? 4 : 1;
        for (let s = 0; s < samples; s++) {
          const d = perShareDelta(state, card, card.choices ? randomPicks(state, card) : null);
          d.forEach((v, i) => (sum[i] += v / samples));
        }
        count++;
      }
      state.rng = rngBackup; // los bots no alteran el azar de la partida
      return sum.map((v) => v / count);
    };
    const rngB = state.rng;
    const turn = avgOf(E.eligibleTurnCards(n).map((i) => E.concretize(Cards.TURN_CARDS[i], E.randomMap(state, Cards.TURN_CARDS[i]))));
    state.rng = rngB;
    const rngC = state.rng;
    const round = avgOf(Cards.ROUND_CARDS.map((c) => E.concretize(c, E.randomMap(state, c))));
    state.rng = rngC;
    const players = state.players.length;
    // Antes de mi próximo turno salen ~1 carta por jugador y 1 de fin de ronda.
    const base = turn.map((v, i) => v * players + round[i]);
    // El bot difícil usa la información privilegiada (las cartas enseñadas que aún no han salido).
    if (hard && state.peek && state.peek.cards) {
      const left = state.turnDeck.slice(0, Math.max(0, state.peek.cards.length - (state.cardsDrawn - state.peek.at)));
      const known = left.slice(0, players).map((e) => E.concretize(Cards.TURN_CARDS[e.idx], e.map));
      if (known.length) {
        const rngD = state.rng;
        const k = avgOf(known).map((v) => v * known.length);
        state.rng = rngD;
        return base.map((v, i) => k[i] + (v - turn[i] * known.length));
      }
    }
    return base;
  }

  // Ejecuta las compras/ventas del bot actual. Devuelve la lista de operaciones hechas.
  function playTrades(state) {
    const pid = state.current;
    const p = state.players[pid];
    const ops = [];
    const doSell = (ci, q) => { if (q > 0) { E.sell(state, pid, ci, q); ops.push({ op: 'sell', ci, qty: q }); } };
    const doBuy = (ci, q) => { if (q > 0) { E.buy(state, pid, ci, q); ops.push({ op: 'buy', ci, qty: q }); } };

    if (p.level === 'facil') {
      const r = () => E.nextRandom(state);
      state.companies.forEach((c, ci) => {
        if (p.shares[ci] > 0 && (c.price <= 200 || r() < 0.25)) doSell(ci, Math.ceil(p.shares[ci] * r()));
      });
      const ci = Math.floor(r() * state.companies.length);
      if (state.companies[ci].price > 200) doBuy(ci, Math.floor(E.maxBuy(state, pid, ci) * (0.3 + 0.5 * r())));
      return ops;
    }

    const hard = p.level === 'dificil';
    const ev = expectedDeltas(state, hard);
    const ratio = ev.map((v, i) => v / state.companies[i].price);
    // 1) vender lo que se espera que pierda valor
    state.companies.forEach((c, ci) => {
      if (p.shares[ci] > 0 && ratio[ci] < (hard ? 0 : -0.02)) doSell(ci, p.shares[ci]);
    });
    // 2) reserva para penalizaciones de acciones que se quedan cerca del suelo
    const risk = state.companies.reduce((sum, c, ci) => sum + (c.price <= 300 ? p.shares[ci] * (state.settings.floorPay === 'drop' ? 500 : state.settings.floorPay) : 0), 0);
    const total = E.wealth(state, p);
    let budget = Math.max(0, p.cash - risk - Math.max(200, total * (hard ? 0.08 : 0.15)));
    // 3) comprar las mejores opciones con rentabilidad esperada positiva, sin pasar del 40 % del patrimonio en una empresa
    const best = ratio.map((r, ci) => ({ r, ci })).filter((x) => x.r > (hard ? 0.015 : 0.03)).sort((a, b) => b.r - a.r).slice(0, hard ? 2 : 3);
    best.forEach((b, k) => {
      const price = state.companies[b.ci].price;
      const share = k === best.length - 1 ? 1 : 0.6;
      const room = Math.max(0, total * (hard ? 0.55 : 0.4) - p.shares[b.ci] * price);
      const qty = Math.min(E.maxBuy(state, pid, b.ci), Math.floor(Math.min(budget * share, room) / price));
      if (qty > 0) {
        doBuy(b.ci, qty);
        budget -= qty * state.companies[b.ci].price;
      }
    });
    return ops;
  }

  // Elige empresas para una carta con elección.
  function choosePicks(state, pid) {
    const card = E.currentCard(state);
    const me = state.players[pid];
    // Cartas de ataque: contra el que va ganando (el fácil, contra cualquiera)
    const playerChoices = card.choices.filter((c) => c.player);
    if (playerChoices.length) {
      const others = state.players.filter((o) => o.id !== pid);
      const target = me.level === 'facil' ? others[Math.floor(E.nextRandom(state) * others.length)]
        : others.slice().sort((a, b) => E.wealth(state, b) - E.wealth(state, a))[0];
      return Object.fromEntries(playerChoices.map((c) => [c.key, target.id]));
    }
    if (me.level === 'facil') return randomPicks(state, card);
    const hard = me.level === 'dificil';
    const keys = card.choices.map((c) => c.key);
    const n = state.companies.length;
    const fixed = E.fixedTargets(card);
    let best = null;
    const rec = (k, used, picks) => {
      if (k === keys.length) {
        const sim = clone(state);
        const before = sim.players.map((p) => E.wealth(sim, p));
        E.applyEffects(sim, card, picks);
        E.resolveAllFloor(sim);
        const after = sim.players.map((p) => E.wealth(sim, p));
        const mine = after[pid] - before[pid];
        const others = sim.players.filter((p) => p.id !== pid).map((p) => after[p.id] - before[p.id]);
        const rivals = others.length ? Math.max(...others) : 0;
        const score = mine - (hard ? 0.9 : 0.4) * rivals;
        if (!best || score > best.score) best = { score, picks: { ...picks } };
        return;
      }
      for (let ci = 0; ci < n; ci++) {
        if (used.has(ci) || fixed.includes(ci)) continue;
        used.add(ci); picks[keys[k]] = ci;
        rec(k + 1, used, picks);
        used.delete(ci); delete picks[keys[k]];
      }
    };
    rec(0, new Set(), {});
    return best.picks;
  }

  // Puja de un bot en la subasta (0 = no puja).
  function auctionBid(state, pid) {
    const a = state.auction;
    const p = state.players[pid];
    if (!a) return 0;
    const ev = expectedDeltas(state, p.level === 'dificil')[a.ci];
    const fair = a.qty * Math.max(100, a.price + ev);
    const r = E.nextRandom(state);
    const f = p.level === 'facil' ? 0.45 + 0.4 * r : p.level === 'dificil' ? 0.8 + 0.15 * r : 0.6 + 0.3 * r;
    const bid = Math.min(fair * f, p.cash * (p.level === 'dificil' ? 0.7 : 0.5));
    return bid >= a.minBid ? Math.floor(bid / 100) * 100 : 0;
  }

  const api = { playTrades, choosePicks, expectedDeltas, auctionBid };
  if (isNode) module.exports = api;
  else root.BolsaBots = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
