/* Motor del juego de bolsa. Sin dependencias del navegador: sirve igual en la app,
 * en los tests de Node y, más adelante, en un servidor para el modo online.
 * Todo el estado es JSON serializable (se puede guardar y enviar por red).
 */
(function (root) {
  const Cards = typeof module !== 'undefined' && module.exports ? require('./cards.js') : root.BolsaCards;

  const MIN_PRICE = 100;
  const MAX_PRICE = 2500;
  const STEP = 100;
  const CELLS = 25;

  const DEFAULT_SETTINGS = {
    startCash: 3000,
    startPrice: 1000,
    floorPay: 200,          // pago por acción si cae por debajo de 100: 200 (recomendado), 500, 1000 o 'drop' (lo que baje)
    roundCards: true,
    drawStarter: true,      // sortear quién empieza (el orden sigue siendo el de la mesa, empezando por el sorteado)       // carta de mercado al final de cada ronda (se puede quitar)
    mode: 'rounds',         // 'rounds' (número de rondas), 'time' (minutos, acaba al cerrar la ronda) o 'cards'
    roundLimit: 10,
    numCompanies: 6,        // empresas en el tablero (4 a 10)
    maxBuyPerTurn: 0,       // máximo de acciones que se pueden comprar por turno (0 = sin límite)
    cardLimit: 25,
    timeLimitMin: 60,
    maxHoldings: 0,         // de cuántas empresas distintas puede tener acciones cada jugador (0 = sin límite)
    attacks: false,         // cartas de ataque entre jugadores
    auctions: false,        // subasta de un paquete de acciones cada 2 rondas (la lleva la interfaz)
    chains: false,          // eventos en cadena: burbujas y rumores
    doubleFinal: false,     // en la última ronda los movimientos valen el doble
    goals: false,           // objetivos secretos con premio al final
    sectors: false,         // tablero agrupado por sectores y noticias de sector (en grupo y en cadena)
    loans: false,           // préstamos del banco con intereses por ronda
    loanRate: 10,           // % de interés por ronda sobre la deuda
    bankruptcy: true,       // false = nadie se queda sin nada: si su fortuna baja de rescueCash, el banco le completa hasta esa cifra
    rescueCash: 1000,
  };

  // --- RNG con semilla (mulberry32) para partidas reproducibles ---
  function nextRandom(state) {
    let t = (state.rng = (state.rng + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  function shuffled(state, n) {
    const arr = Array.from({ length: n }, (_, i) => i);
    for (let i = n - 1; i > 0; i--) {
      const j = Math.floor(nextRandom(state) * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  const nCompanies = (s) => Math.max(4, Math.min(Cards.COMPANIES.length, s.numCompanies || 6));
  // Empresas de la partida: las n primeras de la lista; con sectores, ordenadas por sector en el tablero.
  function pickCompanies(s) {
    const list = Cards.COMPANIES.slice(0, nCompanies(s));
    if (!s.sectors) return list;
    const order = Cards.SECTORS.map((x) => x.id);
    return list.map((c, i) => ({ c, i })).sort((a, b) => order.indexOf(a.c.sector) - order.indexOf(b.c.sector) || a.i - b.i).map((x) => x.c);
  }

  // --- Cartas adaptadas al número de empresas ---
  // Los índices fijos de una carta (0, 1, 2...) son "huecos": al girarla se asignan al azar
  // a empresas distintas de la partida. Así la misma carta sirve con 4 o con 10 empresas.
  function numericTargets(card) {
    return [...new Set(card.effects.map((e) => e.target).filter((t) => typeof t === 'number'))].sort((a, b) => a - b);
  }
  const companyChoices = (card) => (card.choices || []).filter((c) => !c.player);
  function isEligible(card, n) {
    return numericTargets(card).length + companyChoices(card).length <= n;
  }
  // withAttacks: incluir las cartas de ataque (solo en el mazo de la partida si la opción está activada).
  function eligibleTurnCards(n, withAttacks) {
    return Cards.TURN_CARDS.map((c, i) => i).filter((i) => isEligible(Cards.TURN_CARDS[i], n) && (!Cards.TURN_CARDS[i].attack || withAttacks));
  }
  // Mazo de tirada: cada entrada lleva ya asignadas sus empresas, para que la
  // "información privilegiada" pueda enseñar las próximas cartas tal y como saldrán.
  function shuffledEligible(state) {
    const ids = eligibleTurnCards(state.companies.length, !!state.settings.attacks && state.players.length > 1);
    return shuffled(state, ids.length).map((k) => ({ idx: ids[k], map: randomMap(state, Cards.TURN_CARDS[ids[k]]) }));
  }
  function ensureDeck(state, n) {
    while (state.turnDeck.length < n) state.turnDeck = state.turnDeck.concat(shuffledEligible(state));
  }
  // Próximas n cartas de tirada (sin sacarlas del mazo).
  function peekTurnCards(state, n) {
    ensureDeck(state, n);
    return state.turnDeck.slice(0, n).map((e) => describe(state, concretize(Cards.TURN_CARDS[e.idx], e.map), 'turn'));
  }
  function randomMap(state, card) {
    const k = numericTargets(card).length;
    return shuffled(state, state.companies.length).slice(0, k);
  }
  function concretize(card, map) {
    const slots = numericTargets(card);
    return {
      ...card,
      effects: card.effects.map((e) => (typeof e.target === 'number' ? { ...e, target: map[slots.indexOf(e.target)] } : e)),
    };
  }
  // Carta de tirada que tiene el jugador en la mano (ya con sus empresas asignadas).
  function currentCard(state) {
    if (!state.pending) return null;
    return concretize(Cards.TURN_CARDS[state.pending.idx], state.pending.map || []);
  }

  function createGame(settings, players, seed, now) {
    const s = Object.assign({}, DEFAULT_SETTINGS, settings || {});
    // Sorteo de quién empieza: se gira la lista para que el sorteado sea el primero.
    const seedValue = (seed === undefined ? Math.floor(Math.random() * 2 ** 32) : seed) >>> 0;
    let starter = 0;
    if (s.drawStarter !== false && players.length > 1) {
      const tmp = { rng: seedValue ^ 0x9e3779b9 };
      starter = Math.floor(nextRandom(tmp) * players.length);
      players = players.slice(starter).concat(players.slice(0, starter));
    }
    const state = {
      version: 4,
      starterIndex: starter, // posición del sorteado en la lista original
      settings: s,
      rng: seedValue,
      companies: pickCompanies(s).map((c) => ({ ...c, price: s.startPrice })),
      players: players.map((p, i) => ({
        id: i,
        name: p.name,
        isBot: !!p.isBot,
        level: p.level || 'normal',
        device: p.device || null,
        cash: s.startCash,
        debt: 0,
        shares: Cards.COMPANIES.slice(0, nCompanies(s)).map(() => 0),
        track: { sold: 0, maxPayout: 0, floorPaid: 0, rescued: 0, auctions: 0, attacks: 0, wasLast: false },
      })),
      current: 0,
      round: 1,
      cardsDrawn: 0,
      turnDeck: [],
      roundDeck: [],
      phase: 'trade', // 'trade' (comprar/vender) -> 'card' (carta girada) -> 'played' -> siguiente jugador | 'ended'
      boughtThisTurn: 0,
      pending: null,
      startedAt: now ?? Date.now(),
      endsAt: s.mode === 'time' ? (now ?? Date.now()) + s.timeLimitMin * 60000 : null,
      history: [],
      log: [],
      turnOps: [],      // operaciones del jugador en el turno actual
      roundFeed: [],    // lo que ha pasado en la ronda en curso
      roundStart: null, // precios al empezar la ronda
    };
    state.turnDeck = shuffledEligible(state);
    state.roundDeck = shuffled(state, Cards.ROUND_CARDS.length);
    state.roundStart = state.companies.map((c) => c.price);
    state.roundStartWealth = state.players.map((p) => wealth(state, p));
    state.chains = [];
    state.sectorChain = [];
    state.floorPending = [];
    state.stats = {};
    state.wealthHistory = [state.roundStartWealth.slice()];
    if (s.goals) state.players.forEach((p) => { p.goal = makeGoal(state); });
    return state;
  }

  // --- Estadísticas de la partida (para el resumen final) ---
  // kind: 'div' dividendos cobrados, 'ceil' cobros por techo, 'floor' pagos por suelo, 'tax' Hacienda, 'interest' intereses, 'sue' demandas perdidas.
  function stat(state, kind, pid, ci, amount) {
    if (!amount) return;
    const st = state.stats || (state.stats = {});
    const k = st[kind] || (st[kind] = { total: 0, byPl: {}, byCo: {}, byPlCo: {} });
    k.total += amount;
    k.byPl[pid] = (k.byPl[pid] || 0) + amount;
    if (ci !== null && ci !== undefined) {
      k.byCo[ci] = (k.byCo[ci] || 0) + amount;
      const pc = k.byPlCo[pid] || (k.byPlCo[pid] = {});
      pc[ci] = (pc[ci] || 0) + amount;
    }
  }

  // --- Utilidades ---
  // Importes con punto de millares siempre (1.000, 4.800, 1.250.000), sin depender del idioma del móvil.
  const fmt = (n) => { const v = Math.round(n); return (v < 0 ? '-' : '') + String(Math.abs(v)).replace(/\B(?=(\d{3})+(?!\d))/g, '.'); };
  const cellOf = (price) => Math.round(price / STEP); // 1..25
  // Fortuna = efectivo + acciones al precio del tablero − lo que se debe al banco.
  function wealth(state, p) {
    return p.cash + p.shares.reduce((sum, q, ci) => sum + q * state.companies[ci].price, 0) - (p.debt || 0);
  }

  // --- Préstamos del banco (opcional) ---
  // Se puede deber como mucho lo que vale tu fortuna. Se pide y se devuelve en tu turno de comprar/vender.
  function maxLoan(state, pid) {
    if (!state.settings.loans) return 0;
    const p = state.players[pid];
    return Math.max(0, Math.floor(wealth(state, p) / STEP) * STEP - (p.debt || 0));
  }
  function borrow(state, pid, amount) {
    if (state.phase !== 'trade' || pid !== state.current) throw new Error('No es tu turno');
    if (!state.settings.loans) throw new Error('Los préstamos no están activados');
    amount = Math.floor(amount / STEP) * STEP;
    if (amount <= 0) return;
    if (amount > maxLoan(state, pid)) throw new Error(`El banco solo te presta ${fmt(maxLoan(state, pid))} €`);
    const p = state.players[pid];
    p.cash += amount; p.debt = (p.debt || 0) + amount;
    if (p.track) p.track.loans = (p.track.loans || 0) + 1;
    log(state, `${p.name} pide un préstamo de ${fmt(amount)}`);
  }
  function repay(state, pid, amount) {
    if (state.phase !== 'trade' || pid !== state.current) throw new Error('No es tu turno');
    const p = state.players[pid];
    amount = Math.min(Math.floor(amount / STEP) * STEP, p.debt || 0, Math.floor(p.cash / STEP) * STEP);
    if (amount <= 0) return;
    p.cash -= amount; p.debt -= amount;
    log(state, `${p.name} devuelve ${fmt(amount)} al banco`);
  }
  // Intereses al final de cada ronda: se pagan del efectivo; lo que no se pueda pagar se suma a la deuda.
  function chargeInterest(state, events) {
    for (const p of state.players) {
      if (!p.debt) continue;
      const amount = Math.max(STEP, Math.ceil((p.debt * (state.settings.loanRate || 10)) / 100 / STEP) * STEP);
      const paid = Math.min(Math.floor(p.cash / STEP) * STEP, amount);
      p.cash -= paid;
      p.debt += amount - paid;
      events.push({ type: 'interest', pid: p.id, amount, paid });
      stat(state, 'interest', p.id, null, amount);
      log(state, `${p.name} paga ${fmt(amount)} de intereses` + (amount > paid ? ` (${fmt(amount - paid)} se suman a su deuda)` : ''));
    }
  }
  function ranking(state) {
    return state.players
      .map((p) => ({ id: p.id, name: p.name, cash: p.cash, wealth: wealth(state, p) }))
      .sort((a, b) => b.wealth - a.wealth);
  }

  // --- Compra / venta ---
  // Acciones que aún se pueden comprar este turno (0 = sin límite configurado -> Infinity).
  function buyAllowance(state) {
    const lim = state.settings.maxBuyPerTurn;
    return lim ? Math.max(0, lim - (state.boughtThisTurn || 0)) : Infinity;
  }
  // Límite de empresas distintas: solo se puede comprar una empresa nueva si no se ha llegado al máximo.
  const holdingsCount = (p) => p.shares.filter((q) => q > 0).length;
  function canHold(state, pid, ci) {
    const lim = state.settings.maxHoldings;
    const p = state.players[pid];
    return !lim || p.shares[ci] > 0 || holdingsCount(p) < lim;
  }
  function maxBuy(state, pid, ci) {
    if (!canHold(state, pid, ci)) return 0;
    return Math.min(Math.floor(state.players[pid].cash / state.companies[ci].price), buyAllowance(state));
  }
  function buy(state, pid, ci, qty) {
    if (state.phase !== 'trade' || pid !== state.current) throw new Error('No es tu turno');
    qty = Math.floor(qty);
    if (qty <= 0) return;
    const p = state.players[pid];
    const cost = qty * state.companies[ci].price;
    if (cost > p.cash) throw new Error('No tienes suficiente dinero');
    if (!canHold(state, pid, ci)) throw new Error(`Solo puedes tener acciones de ${state.settings.maxHoldings} ${state.settings.maxHoldings === 1 ? 'empresa' : 'empresas'} a la vez`);
    if (qty > buyAllowance(state)) throw new Error(`Solo puedes comprar ${state.settings.maxBuyPerTurn} acciones por turno`);
    p.cash -= cost;
    state.boughtThisTurn = (state.boughtThisTurn || 0) + qty;
    p.shares[ci] += qty;
    recordOp(state, 'buy', ci, qty);
    log(state, `${p.name} compra ${qty} ${state.companies[ci].short} a ${fmt(state.companies[ci].price)}`);
  }
  function sell(state, pid, ci, qty) {
    if (state.phase !== 'trade' || pid !== state.current) throw new Error('No es tu turno');
    qty = Math.floor(qty);
    if (qty <= 0) return;
    const p = state.players[pid];
    if (qty > p.shares[ci]) throw new Error('No tienes tantas acciones');
    p.shares[ci] -= qty;
    p.cash += qty * state.companies[ci].price;
    if (p.track) p.track.sold += qty;
    recordOp(state, 'sell', ci, qty);
    log(state, `${p.name} vende ${qty} ${state.companies[ci].short} a ${fmt(state.companies[ci].price)}`);
  }

  // Acumula compras/ventas del turno (comprar y vender la misma empresa se compensa).
  function recordOp(state, op, ci, qty) {
    if (!state.turnOps) state.turnOps = [];
    const signed = op === 'buy' ? qty : -qty;
    const prev = state.turnOps.find((o) => o.ci === ci);
    if (prev) prev.net += signed; else state.turnOps.push({ ci, net: signed });
    state.turnOps = state.turnOps.filter((o) => o.net !== 0);
  }

  // Resume los eventos de movimiento por empresa: precio inicial y final.
  function summarizeMoves(events) {
    const out = [];
    for (const ev of events) {
      if (ev.type !== 'move') continue;
      const m = out.find((x) => x.ci === ev.ci);
      if (m) m.to = ev.to; else out.push({ ci: ev.ci, from: ev.from, to: ev.to });
    }
    return out;
  }

  function log(state, text) {
    state.log.push(text);
    if (state.log.length > 200) state.log.shift();
  }

  const groupSize = (n) => Math.max(1, Math.min(3, Math.floor(n / 2)));
  function groupLabel(state, group) {
    const k = groupSize(state.companies.length);
    return {
      all: 'todas', others: 'todas las demás', highest: 'la más cara', lowest: 'la más barata',
      top3: k === 1 ? 'la más cara' : `las ${k} más caras`, bottom3: k === 1 ? 'la más barata' : `las ${k} más baratas`,
      atFloor: 'las que están en 100', atCeil: 'las que están en 2.500',
    }[group] || '?';
  }

  // --- Resolución de objetivos de un efecto ---
  function resolveTargets(state, target, picks, ctx) {
    const n = state.companies.length;
    const all = Array.from({ length: n }, (_, i) => i);
    const byPrice = all.slice().sort((a, b) => state.companies[a].price - state.companies[b].price || a - b);
    if (typeof target === 'number') return [target];
    if (target === 'others') {
      // "Tres puntos": todas menos las que nombra la carta (fijas o elegidas)
      const named = new Set(ctx.card.effects.map((e) => e.target).filter((t) => typeof t === 'number'));
      ctx.card.effects.forEach((e) => { if (e.target && e.target.choose && picks) named.add(picks[e.target.choose]); });
      return all.filter((i) => !named.has(i));
    }
    if (target && typeof target === 'object' && target.choose) {
      const ci = picks && picks[target.choose];
      if (ci === undefined || ci === null) throw new Error('Falta elegir empresa para ' + target.choose);
      return [ci];
    }
    switch (target) {
      case 'all': return all;
      case 'highest': {
        const max = Math.max(...all.map((i) => state.companies[i].price));
        return [all.find((i) => state.companies[i].price === max)];
      }
      case 'lowest': {
        const min = Math.min(...all.map((i) => state.companies[i].price));
        return [all.find((i) => state.companies[i].price === min)];
      }
      // "Las más caras / baratas": 3 como máximo y nunca más de la mitad, para que no se solapen
      case 'top3': return byPrice.slice(-groupSize(n));
      case 'bottom3': return byPrice.slice(0, groupSize(n));
      case 'atFloor': return all.filter((i) => state.companies[i].price <= MIN_PRICE);
      case 'atCeil': return all.filter((i) => state.companies[i].price >= MAX_PRICE);
      default: return [];
    }
  }

  // Cuánto se paga por acción cuando una acción cae por debajo de 100.
  // floorPay: 200 (recomendado), 500, 1000 = precio fijo; 'drop' = lo que baja por debajo de 100.
  function floorPayment(state, raw) {
    const fp = state.settings.floorPay;
    return fp === 'drop' ? MIN_PRICE - raw : fp;
  }

  /* Cobra la deuda del suelo a un jugador. Si no tiene dinero suficiente:
   *  1) vende al banco a 100 las acciones de esa empresa, las justas para pagar;
   *  2) si aún no llega, vende sus otras acciones al precio del tablero (de la más barata a la más cara);
   *  3) si ni así llega, paga lo que tiene y el resto de la deuda se perdona. */
  // Sin bancarrota: quien se queda por debajo del mínimo recibe del banco lo que le falta.
  function rescueBroke(state, events) {
    const st = state.settings;
    if (st.bankruptcy !== false) return;
    const min = st.rescueCash || 1000;
    for (const p of state.players) {
      const w = wealth(state, p);
      if (w < min) {
        const amount = min - w;
        p.cash += amount;
        if (p.track) p.track.rescued += 1;
        events.push({ type: 'rescue', pid: p.id, amount });
        log(state, `${p.name} recibe ${amount} de rescate del banco`);
      }
    }
  }

  /* Suelo (v0.13): cuando una acción cae por debajo de 100, cada dueño ELIGE:
   *  - 'pay': paga perShare por acción y se queda las acciones (si no le llega el efectivo, se venden otras
   *           acciones suyas, las más baratas primero, al precio del tablero). Solo si le llega.
   *  - 'surrender': entrega todas sus acciones de esa empresa y no paga nada.
   * Mientras no elige, la deuda queda en state.floorPending. */
  function addFloorDebt(state, p, ci, q, perShare, events) {
    state.floorPending = state.floorPending || [];
    const ex = state.floorPending.find((x) => x.pid === p.id && x.ci === ci);
    if (ex) { ex.perShare += perShare; ex.debt = ex.perShare * ex.q; }
    else state.floorPending.push({ pid: p.id, ci, q, perShare, debt: perShare * q });
    events.push({ type: 'floorhit', pid: p.id, ci, q, perShare });
  }
  const otherSharesValue = (state, p, ci) => p.shares.reduce((sum, q, i) => sum + (i === ci ? 0 : q * state.companies[i].price), 0);
  function canPayFloor(state, item) {
    const p = state.players[item.pid];
    return p.cash + otherSharesValue(state, p, item.ci) >= item.debt;
  }
  // Lo que elegiría un bot (o un jugador que no contesta): pagar si le compensa y le llega con el efectivo.
  function autoFloorChoice(state, item) {
    const p = state.players[item.pid];
    return p.cash >= item.debt && item.debt <= item.q * 300 ? 'pay' : 'surrender';
  }
  // plan (opcional): {ci: cantidad} acciones que el jugador elige vender para pagar. Sin plan, las más baratas primero.
  function resolveFloor(state, k, choice, plan) {
    const item = state.floorPending && state.floorPending[k];
    if (!item) return [];
    const events = [];
    const p = state.players[item.pid];
    const c = state.companies[item.ci];
    const q = Math.min(item.q, p.shares[item.ci]);
    if (choice === 'pay' && canPayFloor(state, item)) {
      let debt = item.debt;
      const sold = [];
      if (plan && typeof plan === 'object') {
        // Primero vende lo que ha elegido el jugador (al precio del tablero); lo que sobre queda en efectivo
        for (const [key, n0] of Object.entries(plan)) {
          const oi = +key;
          if (oi === item.ci || !(oi >= 0 && oi < state.companies.length)) continue;
          const n = Math.max(0, Math.min(Math.floor(n0) || 0, p.shares[oi]));
          if (!n) continue;
          p.shares[oi] -= n;
          p.cash += n * state.companies[oi].price;
          if (p.track) p.track.sold += n;
          sold.push({ ci: oi, qty: n, price: state.companies[oi].price });
        }
      }
      const fromCash = Math.min(p.cash, debt);
      p.cash -= fromCash; debt -= fromCash;
      if (debt > 0) {
        const others = state.companies.map((co, i) => i).filter((i) => i !== item.ci && p.shares[i] > 0)
          .sort((x, y) => state.companies[x].price - state.companies[y].price);
        for (const oi of others) {
          if (debt <= 0) break;
          const price = state.companies[oi].price;
          const n = Math.min(p.shares[oi], Math.ceil(debt / price));
          p.shares[oi] -= n;
          const got = n * price;
          const used = Math.min(got, debt);
          debt -= used; p.cash += got - used;
          if (p.track) p.track.sold += n;
          sold.push({ ci: oi, qty: n, price });
        }
      }
      if (p.track) p.track.floorPaid += 1;
      stat(state, 'floor', p.id, item.ci, item.debt);
      events.push({ type: 'penalty', pid: p.id, ci: item.ci, perShare: item.perShare, owed: item.debt, amount: item.debt, sold, forgiven: 0, kept: q });
      log(state, `${p.name} paga ${fmt(item.debt)} por sus ${q} ${c.short} bajo 100 y se las queda` +
        (sold.length ? ` (vende ${sold.map((x) => `${x.qty} ${state.companies[x.ci].short}`).join(', ')})` : ''));
    } else {
      p.shares[item.ci] -= q;
      if (p.track) p.track.floorPaid += 1;
      events.push({ type: 'surrender', pid: p.id, ci: item.ci, qty: q, value: q * c.price });
      log(state, `${p.name} entrega sus ${q} ${c.short} en vez de pagar`);
    }
    state.floorPending.splice(k, 1);
    if (!state.floorPending.length) rescueBroke(state, events);
    return events;
  }
  // Resuelve todas las deudas pendientes con la elección automática (bots, simulaciones y por seguridad).
  function resolveAllFloor(state, events) {
    const out = events || [];
    while (state.floorPending && state.floorPending.length) out.push(...resolveFloor(state, 0, autoFloorChoice(state, state.floorPending[0])));
    return out;
  }

  // Mueve una acción a un precio "bruto" y aplica las reglas de suelo y techo.
  function movePrice(state, ci, raw, events) {
    const c = state.companies[ci];
    const from = c.price;
    raw = Math.round(raw / STEP) * STEP;
    let to = raw;
    if (raw > MAX_PRICE) {
      to = MAX_PRICE;
      const excess = raw - MAX_PRICE;
      for (const p of state.players) {
        if (p.shares[ci] > 0) {
          const amount = excess * p.shares[ci];
          p.cash += amount;
          if (p.track) p.track.maxPayout = Math.max(p.track.maxPayout, amount);
          events.push({ type: 'payout', pid: p.id, ci, perShare: excess, amount });
          stat(state, 'ceil', p.id, ci, amount);
          log(state, `${p.name} cobra ${fmt(amount)} por el exceso de ${c.short} sobre 2.500`);
        }
      }
    } else if (raw < MIN_PRICE) {
      to = MIN_PRICE;
      const perShare = floorPayment(state, raw);
      for (const p of state.players) {
        const q = p.shares[ci];
        if (q > 0) addFloorDebt(state, p, ci, q, perShare, events);
      }
    }
    c.price = to;
    events.push({ type: 'move', ci, from, to, raw });
  }

  const isFinalRound = (state) => !!state.settings.doubleFinal && state.settings.mode === 'rounds' && state.round === state.settings.roundLimit;
  const roundDown = (v) => Math.floor(v / STEP) * STEP;

  // Cartas de ataque: el jugador que gira (state.current) contra el elegido.
  function applyAttack(state, e, picks, events) {
    const att = state.players[state.current];
    const v = state.players[picks && picks[e.target.player]];
    if (!v || v.id === att.id) return;
    if (att.track) att.track.attacks += 1;
    if (e.op === 'audit') {
      const amount = roundDown((v.cash * e.value) / 100);
      v.cash -= amount;
      events.push({ type: 'tax', pid: v.id, amount, audit: true });
      stat(state, 'tax', v.id, null, amount);
      log(state, `${att.name} manda a Hacienda a ${v.name}: paga ${fmt(amount)}`);
    } else if (e.op === 'sue') {
      const amount = roundDown((v.cash * e.value) / 100);
      v.cash -= amount; att.cash += amount;
      events.push({ type: 'sue', pid: v.id, amount: -amount, by: att.id });
      stat(state, 'sue', v.id, null, amount);
      events.push({ type: 'sue', pid: att.id, amount, from: v.id });
      log(state, `${att.name} gana la demanda a ${v.name}: cobra ${fmt(amount)}`);
    } else if (e.op === 'raid') {
      // OPA hostil: compra la mitad de la empresa en la que el otro tiene más valor, al precio del tablero
      let best = -1;
      v.shares.forEach((q, ci) => { if (q > 0 && (best < 0 || q * state.companies[ci].price > v.shares[best] * state.companies[best].price)) best = ci; });
      if (best < 0) { events.push({ type: 'raid', pid: att.id, from: v.id, ci: null, qty: 0, amount: 0 }); return; }
      const price = state.companies[best].price;
      const qty = Math.min(Math.floor((v.shares[best] * e.value) / 100) || 1, Math.floor(att.cash / price));
      if (qty <= 0) { events.push({ type: 'raid', pid: att.id, from: v.id, ci: best, qty: 0, amount: 0 }); return; }
      v.shares[best] -= qty; att.shares[best] += qty;
      v.cash += qty * price; att.cash -= qty * price;
      events.push({ type: 'raid', pid: att.id, from: v.id, ci: best, qty, amount: qty * price });
      log(state, `${att.name} lanza una OPA hostil a ${v.name}: le compra ${qty} ${state.companies[best].short}`);
    }
  }

  function applyEffects(state, card, picks) {
    const events = [];
    const k = isFinalRound(state) ? 2 : 1; // ronda final doble
    for (const e0 of card.effects) {
      const e = k === 2 && ['add', 'dividend', 'bonus', 'toward'].includes(e0.op) ? { ...e0, value: e0.value * 2 } : e0;
      if (e.target && typeof e.target === 'object' && 'player' in e.target) { applyAttack(state, e, picks, events); continue; }
      if (e.op === 'tax') {
        for (const p of state.players) {
          const amount = Math.floor((p.cash * e.value) / 100 / STEP) * STEP; // siempre múltiplo de 100
          p.cash -= amount;
          events.push({ type: 'tax', pid: p.id, amount });
          stat(state, 'tax', p.id, null, amount);
        }
        continue;
      }
      if (e.op === 'peek') {
        events.push({ type: 'peek', cards: peekTurnCards(state, e.value) });
        continue;
      }
      if (e.op === 'bonus') {
        for (const p of state.players) {
          p.cash += e.value;
          events.push({ type: 'bonus', pid: p.id, amount: e.value });
        }
        continue;
      }
      const targets = resolveTargets(state, e.target, picks, { card });
      for (const ci of targets) {
        const price = state.companies[ci].price;
        switch (e.op) {
          case 'add': movePrice(state, ci, price + e.value, events); break;
          case 'mul': movePrice(state, ci, price * e.value, events); break;
          case 'div': movePrice(state, ci, Math.floor(price / e.value / STEP) * STEP, events); break; // redondea a la baja: 1.500 / 2 = 700
          case 'set': movePrice(state, ci, e.value, events); break;
          case 'toward': {
            const target = state.settings.startPrice;
            const raw = price > target ? Math.max(target, price - e.value) : Math.min(target, price + e.value);
            movePrice(state, ci, raw, events);
            break;
          }
          case 'dividend':
          case 'dividendPct': {
            // siempre múltiplos de 100 (mínimo 100 por acción)
            const perShare = e.op === 'dividend' ? e.value : Math.max(STEP, Math.round((price * e.value) / 100 / STEP) * STEP);
            for (const p of state.players) {
              if (p.shares[ci] > 0) {
                const amount = perShare * p.shares[ci];
                p.cash += amount;
                events.push({ type: 'dividend', pid: p.id, ci, perShare, amount });
                stat(state, 'div', p.id, ci, amount);
              }
            }
            break;
          }
          default: throw new Error('Efecto desconocido ' + e.op);
        }
      }
    }
    return events;
  }

  function drawFrom(state, deckName, cards) {
    if (state[deckName].length === 0) state[deckName] = shuffled(state, cards.length);
    return state[deckName].shift();
  }

  function isTimeUp(state, now) {
    return state.settings.mode === 'time' && state.endsAt !== null && (now ?? Date.now()) >= state.endsAt;
  }

  /* Flujo de un turno (v0.5), en el orden del juego de mesa:
   *   'trade'  -> el jugador compra/vende y llama a startTurn() para girar la carta.
   *   'card'   -> playCard(picks): si la carta tiene elección, el jugador elige; se aplica la carta.
   *   'played' -> endTurn(): pasa al siguiente jugador (y al cerrar la ronda sale la carta de mercado). */
  function startTurn(state) {
    if (state.phase !== 'trade') throw new Error('Ahora no se puede girar carta');
    resolveAllFloor(state);
    ensureDeck(state, 1);
    const entry = state.turnDeck.shift();
    const idx = entry.idx;
    state.cardsDrawn += 1;
    state.pending = { deck: 'turn', idx, chooser: state.current, map: entry.map };
    state.phase = 'card';
    if (!state.roundStart) state.roundStart = state.companies.map((c) => c.price);
    return pendingCard(state);
  }

  function pendingCard(state) {
    return state.pending ? describe(state, currentCard(state), 'turn') : null;
  }

  // Empresas que no se pueden elegir en una carta porque ya tienen un movimiento fijo.
  function fixedTargets(card) {
    return [...new Set(card.effects.map((e) => e.target).filter((t) => typeof t === 'number'))];
  }

  function playCard(state, picks) {
    if (state.phase !== 'card') throw new Error('No hay ninguna carta por jugar');
    const card = currentCard(state);
    if (card.choices && card.choices.length) {
      picks = picks || {};
      for (const c of card.choices.filter((x) => x.player)) {
        const v = picks[c.key];
        if (!Number.isInteger(v) || v < 0 || v >= state.players.length || v === state.current) throw new Error('Elige a otro jugador');
      }
      const chosen = companyChoices(card).map((c) => picks[c.key]);
      if (chosen.some((v) => v === undefined || v < 0 || v >= state.companies.length)) throw new Error('Elección incompleta');
      if (chosen.some((v) => fixedTargets(card).includes(v))) throw new Error('Esa empresa ya tiene un movimiento fijo en esta carta');
      if (new Set(chosen).size !== chosen.length) throw new Error('Las empresas elegidas deben ser distintas');
    } else {
      picks = null;
    }
    const turnCard = describe(state, card, 'turn', picks);
    const turnEvents = applyEffects(state, card, picks);
    if (!(state.floorPending || []).length) rescueBroke(state, turnEvents);
    const moves = summarizeMoves(turnEvents);
    log(state, `${state.players[state.current].name} juega la carta ${turnCard.title}`);
    state.pending = null;
    if (!state.roundFeed) state.roundFeed = [];
    state.roundFeed.push({ pid: state.current, title: turnCard.title, ops: (state.turnOps || []).slice(), moves });
    state.lastPlay = { pid: state.current, card: turnCard, moves, events: turnEvents };
    state.history.push(state.companies.map((c) => c.price));
    state.phase = 'played';
    return { turnCard, turnEvents, moves, player: state.current };
  }

  // --- Eventos en cadena (opcional): burbujas y rumores que duran varias rondas ---
  function runChains(state, events) {
    const news = [];
    const name = (ci) => state.companies[ci].short;
    state.chains = state.chains || [];
    for (const c of state.chains.slice()) {
      if (c.type === 'bubble') {
        if (c.left > 0) {
          movePrice(state, c.ci, state.companies[c.ci].price + 300, events);
          c.left -= 1;
          news.push(c.left > 0 ? `🫧 La burbuja de ${name(c.ci)} sigue hinchándose: sube 300 (estalla dentro de ${c.left + 1} rondas)` : `🫧 La burbuja de ${name(c.ci)} sube 300 por última vez… ¡la próxima ronda estalla!`);
        } else {
          movePrice(state, c.ci, state.companies[c.ci].price - 1200, events);
          news.push(`💥 ¡Estalla la burbuja de ${name(c.ci)}! Baja 1.200`);
          state.chains.splice(state.chains.indexOf(c), 1);
        }
      } else if (c.type === 'rumor' && c.due === state.round) {
        movePrice(state, c.ci, state.companies[c.ci].price + c.sign * 600, events);
        news.push(`📣 Se confirma el rumor de ${name(c.ci)}: ${c.sign > 0 ? 'sube' : 'baja'} 600`);
        state.chains.splice(state.chains.indexOf(c), 1);
      }
    }
    if (state.chains.length < 2 && nextRandom(state) < 0.4) {
      const busy = new Set(state.chains.map((c) => c.ci));
      const free = state.companies.map((_, i) => i).filter((i) => !busy.has(i));
      if (free.length) {
        const ci = free[Math.floor(nextRandom(state) * free.length)];
        if (nextRandom(state) < 0.5) {
          state.chains.push({ type: 'bubble', ci, left: 3 });
          news.push(`🫧 Empieza una burbuja en ${name(ci)}: subirá 300 durante 3 rondas y después estallará (−1.200)`);
        } else {
          state.chains.push({ type: 'rumor', ci, due: state.round + 1, sign: nextRandom(state) < 0.5 ? 1 : -1 });
          news.push(`📣 Rumor sobre ${name(ci)}: al final de la próxima ronda se moverá 600… ¿arriba o abajo?`);
        }
      }
    }
    return news;
  }

  // --- Noticias de sector (opcional): mueven un sector entero y pueden encadenar otro la ronda siguiente ---
  function runSectorNews(state, events) {
    const news = [];
    const inGame = (sec) => state.companies.map((c, i) => i).filter((i) => state.companies[i].sector === sec);
    const secName = (id) => { const x = Cards.SECTORS.find((q) => q.id === id); return x ? `${x.ico} ${x.name}` : id; };
    const shorts = (ids) => ids.map((i) => state.companies[i].short).join(', ');
    const moveSector = (sec, value) => { const ids = inGame(sec); ids.forEach((ci) => movePrice(state, ci, state.companies[ci].price + value, events)); return ids; };
    // 1) Consecuencias en cadena que tocaban esta ronda
    state.sectorChain = state.sectorChain || [];
    for (const c of state.sectorChain.filter((x) => x.due <= state.round)) {
      const ids = moveSector(c.sector, c.value);
      if (ids.length) news.push({ kind: 'chain', text: `🔗 En cadena: ${c.text}. ${secName(c.sector)} ${c.value > 0 ? 'sube' : 'baja'} ${fmt(Math.abs(c.value))} (${shorts(ids)})`, sector: c.sector, value: c.value, cis: ids });
    }
    state.sectorChain = state.sectorChain.filter((x) => x.due > state.round);
    // 2) Noticia nueva (6 de cada 10 rondas), solo de sectores que están en la partida
    if (nextRandom(state) < 0.6) {
      const pool = Cards.SECTOR_NEWS.filter((nw) => inGame(nw.sector).length);
      if (pool.length) {
        const nw = pool[Math.floor(nextRandom(state) * pool.length)];
        const ids = moveSector(nw.sector, nw.value);
        let text = `${nw.ico} ${nw.title}: ${secName(nw.sector)} ${nw.value > 0 ? 'sube' : 'baja'} ${fmt(Math.abs(nw.value))} (${shorts(ids)})`;
        if (nw.next && inGame(nw.next.sector).length) {
          state.sectorChain.push({ sector: nw.next.sector, value: nw.next.value, text: nw.next.text, due: state.round + 1 });
          text += `. Atención: la próxima ronda ${secName(nw.next.sector)} ${nw.next.value > 0 ? 'subirá' : 'bajará'} ${fmt(Math.abs(nw.next.value))}`;
        }
        news.push({ kind: 'news', text, sector: nw.sector, value: nw.value, cis: ids });
      }
    }
    return news;
  }

  // --- Subasta (opcional): un paquete de acciones con puja a sobre cerrado ---
  function openAuction(state) {
    const n = state.companies.length;
    const ci = Math.floor(nextRandom(state) * n);
    const price = state.companies[ci].price;
    const avg = state.players.reduce((s, p) => s + wealth(state, p), 0) / state.players.length;
    const qty = Math.max(3, Math.min(200, Math.round((avg * 0.15) / price)));
    const value = qty * price;
    state.auction = { ci, qty, price, value, minBid: Math.max(STEP, roundDown(value * 0.5)), bids: {} };
    return state.auction;
  }
  function placeBid(state, pid, amount) {
    const a = state.auction;
    if (!a) return;
    amount = roundDown(Math.max(0, Math.min(amount || 0, state.players[pid].cash)));
    a.bids[pid] = amount >= a.minBid ? amount : 0;
  }
  function closeAuction(state) {
    const a = state.auction;
    if (!a) return null;
    let win = null;
    for (let i = 0; i < state.players.length; i++) {
      const b = a.bids[i] || 0;
      if (b >= a.minBid && b <= state.players[i].cash && (!win || b > win.amount)) win = { pid: i, amount: b };
    }
    const res = { ci: a.ci, qty: a.qty, value: a.value, minBid: a.minBid, bids: { ...a.bids }, winner: win ? win.pid : null, amount: win ? win.amount : 0, events: [] };
    if (win) {
      const p = state.players[win.pid];
      p.cash -= win.amount;
      p.shares[a.ci] += a.qty;
      if (p.track) p.track.auctions += 1;
      res.events.push({ type: 'auction', pid: p.id, ci: a.ci, qty: a.qty, amount: -win.amount });
      log(state, `${p.name} gana la subasta: ${a.qty} ${state.companies[a.ci].short} por ${fmt(win.amount)}`);
    }
    state.auction = null;
    return res;
  }

  // --- Objetivos secretos (opcional) ---
  function makeGoal(state) {
    const n = state.companies.length;
    const ci = Math.floor(nextRandom(state) * n);
    const c = state.companies[ci];
    const sc = state.settings.startCash;
    const opts = [
      { id: 'hold', ci, qty: 20, text: `Acaba con al menos 20 acciones de ${c.short}` },
      { id: 'top', ci, text: `Acaba siendo quien más acciones tiene de ${c.short}` },
      { id: 'cash', amount: sc * 10, text: `Acaba con al menos ${fmt(sc * 10)} € en efectivo` },
      { id: 'all', text: 'Acaba con acciones de todas las empresas' },
      { id: 'total', qty: 60, text: 'Acaba con 60 acciones o más en total' },
    ];
    return opts[Math.floor(nextRandom(state) * opts.length)];
  }
  function goalDone(state, p) {
    const g = p.goal;
    if (!g) return false;
    switch (g.id) {
      case 'hold': return p.shares[g.ci] >= g.qty;
      case 'top': return p.shares[g.ci] > 0 && state.players.every((o) => o.id === p.id || o.shares[g.ci] < p.shares[g.ci]);
      case 'cash': return p.cash >= g.amount;
      case 'all': return p.shares.every((q) => q > 0);
      case 'total': return p.shares.reduce((a, b) => a + b, 0) >= g.qty;
      default: return false;
    }
  }
  const GOAL_BONUS_PCT = 20;
  function applyGoals(state) {
    return state.players.map((p) => {
      const done = goalDone(state, p);
      const bonus = done ? Math.max(1000, roundDown((wealth(state, p) * GOAL_BONUS_PCT) / 100)) : 0;
      p.cash += bonus;
      return { pid: p.id, text: p.goal ? p.goal.text : '', done, bonus };
    });
  }

  function endTurn(state, now) {
    if (state.phase !== 'played') throw new Error('No se puede terminar el turno ahora');
    resolveAllFloor(state);
    const result = { player: state.current, ops: state.turnOps || [] };
    state.turnOps = [];
    state.boughtThisTurn = 0;

    state.current = (state.current + 1) % state.players.length;
    if (state.current === 0) {
      // Fin de ronda: carta de mercado (si está activada) y resumen
      result.roundEnd = true;
      if (state.settings.roundCards !== false) {
        const ridx = drawFrom(state, 'roundDeck', Cards.ROUND_CARDS);
        const rc = concretize(Cards.ROUND_CARDS[ridx], randomMap(state, Cards.ROUND_CARDS[ridx]));
        result.roundCard = describe(state, rc, 'round');
        result.roundEvents = applyEffects(state, rc, null);
      } else {
        result.roundEvents = [];
      }
      if (state.settings.chains) result.chainNews = runChains(state, result.roundEvents);
      if (state.settings.sectors) result.sectorNews = runSectorNews(state, result.roundEvents);
      if (state.settings.loans) chargeInterest(state, result.roundEvents);
      if (!(state.floorPending || []).length) rescueBroke(state, result.roundEvents);
      result.roundSummary = {
        round: state.round,
        start: state.roundStart,
        end: state.companies.map((c) => c.price),
        feed: state.roundFeed || [],
        roundMoves: summarizeMoves(result.roundEvents),
        wealthStart: state.roundStartWealth || null,
        wealthEnd: state.players.map((p) => wealth(state, p)),
      };
      state.roundStartWealth = result.roundSummary.wealthEnd;
      state.wealthHistory = state.wealthHistory || [];
      state.wealthHistory.push(result.roundSummary.wealthEnd.slice());
      if (state.players.length > 1) {
        const last = ranking(state).slice(-1)[0];
        const half = state.settings.mode === 'rounds' ? state.round >= state.settings.roundLimit / 2 : state.round >= 3;
        if (half && state.players[last.id].track) state.players[last.id].track.wasLast = true;
      }
      state.roundFeed = [];
      state.roundStart = state.companies.map((c) => c.price);
      log(state, `Fin de ronda ${state.round}` + (result.roundCard ? `: ${result.roundCard.title}` : ''));
      state.round += 1;
      state.history.push(state.companies.map((c) => c.price));
    }

    const st = state.settings;
    const roundClosed = !!result.roundEnd;
    const done =
      (st.mode === 'cards' && state.cardsDrawn >= st.cardLimit) ||
      (st.mode === 'rounds' && roundClosed && state.round > st.roundLimit) ||
      (st.mode === 'time' && roundClosed && isTimeUp(state, now));
    if (done) {
      resolveAllFloor(state, result.roundEvents);
      if (state.settings.goals) result.goals = state.goalResults = applyGoals(state);
      state.phase = 'ended';
      result.ended = true;
      result.ranking = ranking(state);
    } else {
      state.phase = 'trade';
    }
    return result;
  }

  // --- Texto legible de una carta ---
  function targetLabel(state, target, picks) {
    const name = (i) => state.companies[i].short;
    if (typeof target === 'number') return name(target);
    if (target && typeof target === 'object' && 'player' in target) {
      return picks && picks[target.player] !== undefined ? state.players[picks[target.player]].name : 'el jugador que elijas';
    }
    if (target && target.choose) {
      return picks && picks[target.choose] !== undefined ? name(picks[target.choose]) : 'una a tu elección';
    }
    return groupLabel(state, target);
  }
  function effectText(state, e, picks) {
    const t = targetLabel(state, e.target, picks);
    const plural = /^(todas|las )/.test(t);
    switch (e.op) {
      case 'add': return `${t} ${e.value > 0 ? (plural ? 'suben' : 'sube') : (plural ? 'bajan' : 'baja')} ${fmt(Math.abs(e.value))}`;
      case 'mul': return `${t} ×${String(e.value).replace('.', ',')}`;
      case 'div': return `${t} ÷${e.value}`;
      case 'set': return `${t} ${plural ? 'vuelven' : 'vuelve'} a ${fmt(e.value)}`;
      case 'toward': return `${t} se acercan ${fmt(e.value)} a 1.000`;
      case 'dividend': return `${t} ${plural ? 'pagan' : 'paga'} ${fmt(e.value)} por acción`;
      case 'dividendPct': return `${t} ${plural ? 'pagan' : 'paga'} el ${e.value} % de su precio por acción`;
      case 'tax': return `cada jugador paga el ${e.value} % de su efectivo`;
      case 'bonus': return `cada jugador recibe ${fmt(e.value)}`;
      case 'peek': return `se enseñan las próximas ${e.value} cartas que se van a girar`;
      case 'audit': return `${t} paga a Hacienda el ${e.value} % de su efectivo`;
      case 'sue': return `${t} te paga el ${e.value} % de su efectivo`;
      case 'raid': return `le compras a ${t} la mitad de sus acciones de la empresa en la que más tiene, al precio del tablero`;
      default: return '';
    }
  }
  // Descripción de una carta ya concreta: texto y lista de movimientos para la interfaz.
  function describe(state, card, deck, picks) {
    const lines = card.effects.map((e) => effectText(state, e, picks));
    const items = card.effects.map((e, i) => ({
      op: e.op, value: e.value, text: lines[i],
      ci: typeof e.target === 'number' ? e.target : (e.target && e.target.choose && picks ? picks[e.target.choose] : null),
      choose: e.target && e.target.choose ? e.target.choose : e.target && typeof e.target === 'object' && 'player' in e.target ? e.target.player : null,
      player: !!(e.target && typeof e.target === 'object' && 'player' in e.target),
      pid: e.target && typeof e.target === 'object' && 'player' in e.target && picks ? picks[e.target.player] : null,
      group: typeof e.target === 'string' ? e.target : null,
      groupLabel: typeof e.target === 'string' ? groupLabel(state, e.target) : null,
    }));
    return {
      deck, title: card.title, items,
      text: card.text || lines.map((l) => l.charAt(0).toUpperCase() + l.slice(1)).join('. ') + '.',
      lines,
      choices: card.choices || null,
      fixed: fixedTargets(card),
    };
  }

  const api = {
    MIN_PRICE, MAX_PRICE, STEP, CELLS, DEFAULT_SETTINGS,
    createGame, peekTurnCards, canHold, maxLoan, borrow, repay, runSectorNews, buy, sell, fixedTargets, summarizeMoves, maxBuy, buyAllowance, startTurn, playCard, pendingCard, endTurn, wealth, ranking, cellOf,
    applyEffects, describe, resolveFloor, resolveAllFloor, autoFloorChoice, canPayFloor, openAuction, placeBid, closeAuction, goalDone, isFinalRound, currentCard, eligibleTurnCards, concretize, randomMap, isTimeUp, fmt, nextRandom, Cards,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.BolsaEngine = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
