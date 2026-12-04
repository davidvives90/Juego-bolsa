/* Interfaz del juego: configuración, tablero, compra/venta, cartas, turnos de bots y final. */
(function () {
  const E = window.BolsaEngine;
  const Bots = window.BolsaBots;
  const SAVE_KEY = 'bolsa.partida.v1';
  const CFG_KEY = 'bolsa.config.v1';
  const app = document.getElementById('app');
  const sheet = document.getElementById('sheet');
  const toastEl = document.getElementById('toast');

  let G = null;               // estado de la partida
  let display = null;         // precios mostrados en el tablero (para animar paso a paso)
  let humanTurnResolve = null;
  let timerId = null;
  let lastHuman = null;

  const fmt = E.fmt;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const save = () => { try { localStorage.setItem(SAVE_KEY, JSON.stringify(G)); } catch (e) { /* sin espacio */ } };

  function toast(text, ms = 1600) {
    toastEl.textContent = text;
    toastEl.classList.remove('hidden');
    clearTimeout(toast.t);
    toast.t = setTimeout(() => toastEl.classList.add('hidden'), ms);
  }

  // ======================= CONFIGURACIÓN =======================
  const defaultCfg = () => ({
    players: [
      { name: 'Tú', type: 'human' },
      { name: 'Bot Lola', type: 'normal' },
      { name: 'Bot Paco', type: 'normal' },
      { name: 'Bot Rita', type: 'facil' },
    ],
    mode: 'rounds', roundLimit: 10, timeLimitMin: 30, floorCap: 500, startCash: 3000,
    theme: 'light', pace: 'normal',
  });
  let cfg = (() => { try { return Object.assign(defaultCfg(), JSON.parse(localStorage.getItem(CFG_KEY))); } catch (e) { return defaultCfg(); } })();
  if (cfg.mode === 'cards') cfg.mode = 'rounds';
  const applyTheme = () => {
    document.documentElement.dataset.theme = cfg.theme;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = cfg.theme === 'dark' ? '#10231c' : '#f3efe6';
  };
  applyTheme();
  const PACE_MS = { fast: 2000, normal: 5000, tap: 0 };
  let step = 1; // cantidad por pulsación: 1, 5, 10 o 'all'
  const botNames = ['Bot Lola', 'Bot Paco', 'Bot Rita', 'Bot Max', 'Bot Sara', 'Bot Teo'];

  function renderSetup() {
    stopTimer();
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(SAVE_KEY)); } catch (e) { saved = null; }
    const canResume = saved && saved.phase !== 'ended';
    const seg = (name, opts, val) => `<div class="seg" data-seg="${name}">${opts.map(([v, l]) => `<button data-v="${v}" class="${String(v) === String(val) ? 'on' : ''}">${l}</button>`).join('')}</div>`;
    app.innerHTML = `
      <div class="setup">
        <h1 class="logo">La Bolsa</h1>
        <p class="tagline">Compra, vende y aguanta el lunes negro.</p>
        ${canResume ? `<button class="primary" id="resume">Continuar partida (ronda ${saved.round})</button><div style="height:14px"></div>` : ''}
        <div class="panel">
          <h2>Jugadores</h2>
          <div id="plist">${cfg.players.map((p, i) => `
            <div class="prow">
              <input data-i="${i}" class="pname" value="${esc(p.name)}" maxlength="14">
              <select data-i="${i}" class="ptype">
                <option value="human" ${p.type === 'human' ? 'selected' : ''}>Humano</option>
                <option value="facil" ${p.type === 'facil' ? 'selected' : ''}>Bot fácil</option>
                <option value="normal" ${p.type === 'normal' ? 'selected' : ''}>Bot normal</option>
              </select>
              <button class="icon-btn pdel" data-i="${i}" ${cfg.players.length <= 2 ? 'disabled' : ''} aria-label="Quitar">✕</button>
            </div>`).join('')}</div>
          ${cfg.players.length < 6 ? '<button class="ghost" id="padd">+ Añadir jugador</button>' : ''}
        </div>
        <div class="panel">
          <h2>Duración</h2>
          ${seg('mode', [['rounds', 'Por rondas'], ['time', 'Por tiempo']], cfg.mode)}
          ${cfg.mode === 'rounds'
            ? seg('roundLimit', [[5, '5'], [10, '10'], [15, '15'], [20, '20']], cfg.roundLimit)
            : seg('timeLimitMin', [[15, '15 min'], [30, '30 min'], [60, '1 hora']], cfg.timeLimitMin)}
          <div class="rules">${cfg.mode === 'rounds' ? 'Una ronda = todos los jugadores juegan su turno y sale la carta de fin de ronda.' : 'Al acabarse el tiempo se termina la ronda en curso y acaba la partida.'}</div>
        </div>
        <div class="panel">
          <h2>Reglas</h2>
          <div class="field"><label>Tope de pago en el suelo (por acción)</label></div>
          ${seg('floorCap', [[200, '200'], [500, '500'], [1000, '1.000']], cfg.floorCap)}
          <div class="field"><label>Dinero inicial</label></div>
          ${seg('startCash', [[3000, '3.000'], [5000, '5.000'], [10000, '10.000']], cfg.startCash)}
        </div>
        <div class="panel">
          <h2>Aspecto y ritmo</h2>
          ${seg('theme', [['light', 'Modo claro'], ['dark', 'Modo oscuro']], cfg.theme)}
          <div class="field"><label>Cartas de los bots</label></div>
          ${seg('pace', [['fast', 'Rápido'], ['normal', 'Normal'], ['tap', 'Tocar para seguir']], cfg.pace)}
        </div>
        <button class="primary" id="start">Empezar partida</button>
        <button class="secondary" id="howto">Cómo se juega</button>
      </div>`;

    app.querySelectorAll('.pname').forEach((el) => el.addEventListener('input', () => { cfg.players[el.dataset.i].name = el.value; storeCfg(); }));
    app.querySelectorAll('.ptype').forEach((el) => el.addEventListener('change', () => { cfg.players[el.dataset.i].type = el.value; storeCfg(); }));
    app.querySelectorAll('.pdel').forEach((el) => el.addEventListener('click', () => { cfg.players.splice(+el.dataset.i, 1); storeCfg(); renderSetup(); }));
    const padd = document.getElementById('padd');
    if (padd) padd.onclick = () => {
      const used = new Set(cfg.players.map((p) => p.name));
      cfg.players.push({ name: botNames.find((n) => !used.has(n)) || 'Bot', type: 'normal' });
      storeCfg(); renderSetup();
    };
    app.querySelectorAll('[data-seg]').forEach((segEl) => segEl.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
      const key = segEl.dataset.seg;
      cfg[key] = ['mode', 'theme', 'pace'].includes(key) ? b.dataset.v : +b.dataset.v;
      storeCfg(); applyTheme(); renderSetup();
    })));
    document.getElementById('start').onclick = startGame;
    document.getElementById('howto').onclick = showHowTo;
    const resume = document.getElementById('resume');
    if (resume) resume.onclick = () => { G = saved; runGame(); };
  }
  function storeCfg() { localStorage.setItem(CFG_KEY, JSON.stringify(cfg)); }

  function showHowTo() {
    openSheet(`<div class="card"><div class="kind">Reglas</div><h3>Cómo se juega</h3>
      <ul>
        <li>Hay 6 empresas. Cada acción vale entre <b>100</b> y <b>2.500</b> y todas empiezan en 1.000.</li>
        <li>En tu turno compras o vendes al precio del tablero y pulsas <b>Terminar turno</b>: se gira una carta que mueve las acciones.</li>
        <li>Cuando todos han jugado, sale una <b>carta de fin de ronda</b>: dividendos, lunes negro, Hacienda…</li>
        <li><b>Suelo:</b> si una acción tiene que bajar de 100, se queda en 100 y cada dueño paga por acción lo que falta (con tope). Si no le llega el dinero, vende al banco a 100 solo las acciones justas para cubrir la deuda y se queda el resto.</li>
        <li><b>Techo:</b> lo que una acción suba por encima de 2.500 lo cobras por cada acción que tengas.</li>
        <li>Gana quien tenga más dinero sumando el valor de sus acciones.</li>
      </ul><button class="go" id="ok">Entendido</button></div>`, { center: true });
    document.getElementById('ok').onclick = closeSheet;
  }

  function startGame() {
    const players = cfg.players.map((p, i) => ({
      name: (p.name || '').trim() || `Jugador ${i + 1}`,
      isBot: p.type !== 'human',
      level: p.type === 'human' ? undefined : p.type,
    }));
    G = E.createGame({
      mode: cfg.mode, roundLimit: cfg.roundLimit, timeLimitMin: cfg.timeLimitMin,
      floorCap: cfg.floorCap, startCash: cfg.startCash,
    }, players);
    lastHuman = null;
    save();
    runGame();
  }

  // ======================= PARTIDA =======================
  function humansCount() { return G.players.filter((p) => !p.isBot).length; }

  async function runGame() {
    display = G.companies.map((c) => c.price);
    renderGame();
    startTimer();
    while (G.phase !== 'ended') {
      const p = G.players[G.current];
      let result;
      if (G.phase === 'choose') {
        // partida guardada a mitad de una elección
        const picks = p.isBot ? Bots.choosePicks(G, G.current) : await askChoice(E.describeCard(G, 'turn', G.pending.idx));
        result = E.resolveChoice(G, picks);
      } else if (p.isBot) {
        renderGame();
        await sleep(500);
        const ops = Bots.playTrades(G);
        renderGame();
        if (ops.length) toast(`${p.name}: ` + ops.map((o) => `${o.op === 'buy' ? 'compra' : 'vende'} ${o.qty} ${G.companies[o.ci].short}`).join(', '), 2000);
        else toast(`${p.name} no opera`, 1200);
        await sleep(ops.length ? 1300 : 800);
        result = E.endTurn(G);
        if (result.needsChoice) result = E.resolveChoice(G, Bots.choosePicks(G, result.chooser));
      } else {
        if (humansCount() > 1 && lastHuman !== p.id) await passDevice(p);
        lastHuman = p.id;
        renderGame();
        await new Promise((r) => (humanTurnResolve = r));
        result = E.endTurn(G);
        if (result.needsChoice) {
          const picks = await askChoice(result.card);
          result = E.resolveChoice(G, picks);
        }
      }
      save();
      await showResult(result, p);
    }
    save();
    renderFinal();
  }

  function passDevice(p) {
    return new Promise((resolve) => {
      openSheet(`<div class="card"><div class="kind">Cambio de jugador</div><h3>Turno de ${esc(p.name)}</h3>
        <p>Pásale el móvil a ${esc(p.name)}.</p><button class="go" id="ok">Soy ${esc(p.name)}, empezar</button></div>`, { center: true });
      document.getElementById('ok').onclick = () => { closeSheet(); resolve(); };
    });
  }

  function renderGame() {
    if (!G) return;
    const p = G.players[G.current];
    const myTurn = G.phase === 'trade' && !p.isBot;
    const progress = G.settings.mode === 'time'
      ? `<span id="clock">${clockText()}</span>`
      : G.settings.mode === 'rounds' ? `Ronda ${G.round}/${G.settings.roundLimit}`
      : `Carta ${Math.min(G.cardsDrawn + 1, G.settings.cardLimit)}/${G.settings.cardLimit}`;
    const axis = [2500, 2000, 1500, 1000, 500, 100].map((v) => `<span style="bottom:${((v / 100 - 1) / 25) * 100 + 2}%">${v >= 1000 ? v / 1000 + 'k' : v}</span>`).join('');
    const trackH = Math.max(220, Math.min(340, Math.round(window.innerHeight * 0.32)));
    app.innerHTML = `
      <div class="game" style="--track-h:${trackH}px">
        <div class="topbar">
          <button id="menu" aria-label="Menú">☰</button>
          <div><span class="who">Juega: ${esc(p.name)}</span></div>
          <div>${progress}</div>
        </div>
        <div class="board">
          <div></div>
          ${G.companies.map((c, i) => `<div class="head" style="background:${c.color};color:${c.text || '#111'}">${c.short}<small id="pr${i}">${fmt(display[i])}</small></div>`).join('')}
          <div class="axis">${axis}</div>
          ${G.companies.map((c, i) => `<div class="track" id="tr${i}"><div class="mid"></div>
            <div class="marker" id="mk${i}" style="background:${c.color};bottom:${((display[i] / 100 - 1) / 25) * 100}%"></div></div>`).join('')}
        </div>
        ${matrixHtml()}
        <div class="trade">${myTurn ? tradeHtml(p) : waitingHtml(p)}</div>
        ${myTurn ? '<div class="endbar"><button class="primary" id="endturn">Terminar turno y girar carta</button></div>' : ''}
      </div>`;
    document.getElementById('menu').onclick = showMenu;
    app.querySelectorAll('[data-pl]').forEach((b) => (b.onclick = () => showPortfolio(G.players[+b.dataset.pl])));
    if (myTurn) bindTrade(p);
  }

  // Tabla con las acciones de todos los jugadores (para decidir viendo a los rivales).
  function matrixHtml() {
    const last = G.roundFeed && G.roundFeed.length ? G.roundFeed[G.roundFeed.length - 1] : null;
    return `<div class="matrix">
      <table>
        <thead><tr><th class="pn">Jugador</th>${G.companies.map((c) => `<th><span class="tk" style="background:${c.color};color:${c.text}">${c.short}</span></th>`).join('')}<th class="money">Dinero<br>Total</th></tr></thead>
        <tbody>${G.players.map((pl) => `<tr data-pl="${pl.id}" class="${pl.id === G.current ? 'turn' : ''}">
          <td class="pn">${pl.isBot ? '🤖' : '🙂'} ${esc(pl.name)}</td>
          ${pl.shares.map((q) => `<td class="${q ? 'has' : 'zero'}">${q || '·'}</td>`).join('')}
          <td class="money"><b>${fmt(pl.cash)}</b><br><span>${fmt(E.wealth(G, pl))}</span></td></tr>`).join('')}</tbody>
      </table>
      ${last ? `<div class="lastcard">Última carta (${esc(G.players[last.pid].name)}): <b>${esc(last.title)}</b> · ${movesInline(last.moves)}</div>` : ''}
    </div>`;
  }

  function movesInline(moves) {
    if (!moves.length) return 'sin cambios';
    return moves.map((m) => {
      const d = m.to - m.from;
      return `<span class="${d > 0 ? 'up' : d < 0 ? 'down' : ''}">${G.companies[m.ci].short} ${d > 0 ? '+' : d < 0 ? '−' : '='}${d ? fmt(Math.abs(d)) : ''}</span>`;
    }).join(' ');
  }

  function movesTable(moves) {
    if (!moves.length) return '';
    return `<table class="moves">${moves.map((m) => {
      const c = G.companies[m.ci];
      const d = m.to - m.from;
      return `<tr><td><span class="tk" style="background:${c.color};color:${c.text}">${c.short}</span></td>
        <td>${fmt(m.from)} → <b>${fmt(m.to)}</b></td>
        <td class="${d > 0 ? 'pos' : d < 0 ? 'neg' : ''}">${d > 0 ? '▲ ' : d < 0 ? '▼ ' : '= '}${fmt(Math.abs(d))}</td></tr>`;
    }).join('')}</table>`;
  }

  function opsText(ops) {
    if (!ops || !ops.length) return 'No ha comprado ni vendido.';
    return ops.map((o) => `${o.net > 0 ? 'Compra' : 'Vende'} ${Math.abs(o.net)} ${G.companies[o.ci].short}`).join(' · ');
  }

  // Cartera de un jugador: acciones, cantidad, valor y dinero.
  function portfolioHtml(pl) {
    const held = G.companies.map((c, ci) => ({ c, q: pl.shares[ci] })).filter((x) => x.q > 0);
    const stockValue = held.reduce((sum, x) => sum + x.q * x.c.price, 0);
    return `<div class="summary">
        <div><span>Dinero</span><b>${fmt(pl.cash)} €</b></div>
        <div><span>Acciones</span><b>${fmt(stockValue)} €</b></div>
        <div><span>Total</span><b>${fmt(pl.cash + stockValue)} €</b></div>
      </div>
      ${held.length ? held.map((x) => `<div class="hold"><i style="background:${x.c.color}"></i><span>${esc(x.c.name)}</span>
        <span><b>${x.q}</b> × ${fmt(x.c.price)}</span><span>${fmt(x.q * x.c.price)} €</span></div>`).join('')
        : '<div class="hold empty">Sin acciones</div>'}`;
  }

  function waitingHtml(p) {
    // Mientras juega otro, se ve la cartera del jugador humano (o de todos si hay varios).
    const humans = G.players.filter((pl) => !pl.isBot);
    const viewers = humans.length === 1 ? humans : humans.filter((pl) => pl.id === lastHuman);
    return `<div class="waiting">${p.isBot ? `${esc(p.name)} está pensando…` : ''}</div>` +
      viewers.map((pl) => `<div class="pf"><h4>Tu cartera · ${esc(pl.name)}</h4>${portfolioHtml(pl)}</div>`).join('');
  }

  function showPortfolio(pl) {
    openSheet(`<div class="card"><div class="kind">Cartera</div><h3>${pl.isBot ? '🤖 ' : ''}${esc(pl.name)}</h3>
      <div class="pf light">${portfolioHtml(pl)}</div><button class="go" id="ok">Cerrar</button></div>`);
    document.getElementById('ok').onclick = closeSheet;
  }

  function tradeHtml(p) {
    const stockValue = p.shares.reduce((sum, q, ci) => sum + q * G.companies[ci].price, 0);
    const steps = [[1, '1'], [5, '5'], [10, '10'], [50, '50'], ['all', 'Todo']];
    return `<div class="summary">
        <div><span>Dinero</span><b>${fmt(p.cash)} €</b></div>
        <div><span>Acciones</span><b>${fmt(stockValue)} €</b></div>
        <div><span>Total</span><b>${fmt(p.cash + stockValue)} €</b></div>
      </div>
      <div class="stepbar"><span>Cantidad</span><div class="seg">${steps.map(([v, l]) => `<button data-step="${v}" class="${String(step) === String(v) ? 'on' : ''}">${l}</button>`).join('')}</div></div>` +
      G.companies.map((c, ci) => {
        const canBuy = E.maxBuy(G, p.id, ci);
        const buyQ = step === 'all' ? canBuy : Math.min(step, canBuy);
        const sellQ = step === 'all' ? p.shares[ci] : Math.min(step, p.shares[ci]);
        return `
        <div class="row">
          <div class="dot" style="background:${c.color}"></div>
          <div class="nm">${esc(c.name)}<small>${fmt(c.price)} €/acción${p.shares[ci] ? ` · valor ${fmt(p.shares[ci] * c.price)} €` : ''}</small></div>
          <div class="own"><b>${p.shares[ci]}</b><small>tienes</small></div>
          <div class="qty">
            <button class="sellb" data-s="${ci}" data-q="${sellQ}" ${sellQ ? '' : 'disabled'}>−${sellQ > 1 ? sellQ : ''}</button>
            <button class="buyb" data-b="${ci}" data-q="${buyQ}" ${buyQ ? '' : 'disabled'}>+${buyQ > 1 ? buyQ : ''}</button>
          </div>
        </div>`;
      }).join('');
  }

  function bindTrade(p) {
    const act = (fn) => { try { fn(); save(); renderGame(); } catch (e) { toast(e.message); } };
    app.querySelectorAll('[data-b]').forEach((b) => (b.onclick = () => act(() => E.buy(G, p.id, +b.dataset.b, +b.dataset.q))));
    app.querySelectorAll('[data-s]').forEach((b) => (b.onclick = () => act(() => E.sell(G, p.id, +b.dataset.s, +b.dataset.q))));
    app.querySelectorAll('[data-step]').forEach((b) => (b.onclick = () => { step = b.dataset.step === 'all' ? 'all' : +b.dataset.step; renderGame(); }));
    document.getElementById('endturn').onclick = () => {
      if (humanTurnResolve) { const r = humanTurnResolve; humanTurnResolve = null; r(); }
    };
  }

  // Anima el tablero hacia los precios indicados.
  function animateTo(prices) {
    prices.forEach((price, i) => {
      const prev = display[i];
      display[i] = price;
      const mk = document.getElementById('mk' + i);
      const pr = document.getElementById('pr' + i);
      if (!mk) return;
      mk.style.bottom = ((price / 100 - 1) / 25) * 100 + '%';
      pr.textContent = fmt(price);
      if (price !== prev) {
        mk.classList.remove('flash-up', 'flash-down');
        void mk.offsetWidth;
        mk.classList.add(price > prev ? 'flash-up' : 'flash-down');
        const d = document.createElement('div');
        d.className = 'delta';
        d.style.bottom = ((price / 100 - 1) / 25) * 100 + 6 + '%';
        d.style.color = price > prev ? 'var(--up)' : 'var(--down)';
        d.textContent = (price > prev ? '+' : '−') + fmt(Math.abs(price - prev));
        document.getElementById('tr' + i).appendChild(d);
        setTimeout(() => d.remove(), 1700);
      }
    });
  }

  function pricesAfter(events, base) {
    const out = base.slice();
    for (const ev of events) if (ev.type === 'move') out[ev.ci] = ev.to;
    return out;
  }

  function eventLines(events) {
    const lines = [];
    for (const ev of events) {
      const pl = ev.pid !== undefined ? G.players[ev.pid].name : '';
      const c = ev.ci !== undefined ? G.companies[ev.ci].short : '';
      if (ev.type === 'payout') lines.push(`<li class="pos">${esc(pl)} cobra ${fmt(ev.amount)} € (techo de ${c})</li>`);
      if (ev.type === 'dividend') lines.push(`<li class="pos">${esc(pl)} cobra ${fmt(ev.amount)} € de dividendos de ${c}</li>`);
      if (ev.type === 'bonus') lines.push(`<li class="pos">${esc(pl)} recibe ${fmt(ev.amount)} €</li>`);
      if (ev.type === 'tax' && ev.amount > 0) lines.push(`<li class="neg">${esc(pl)} paga ${fmt(ev.amount)} € a Hacienda</li>`);
      if (ev.type === 'penalty') {
        lines.push(ev.forcedSale
          ? `<li class="neg">${esc(pl)} no puede pagar ${fmt(ev.owed)} € (suelo de ${c}): vende a la fuerza ${ev.lostShares} acciones a 100 y se queda ${G.players[ev.pid].shares[ev.ci]}</li>`
          : ev.lostShares
          ? `<li class="neg">${esc(pl)} no puede pagar ${fmt(ev.owed)} € (suelo de ${c}): paga ${fmt(ev.amount)} € y pierde ${ev.lostShares} acciones</li>`
          : `<li class="neg">${esc(pl)} paga ${fmt(ev.amount)} € (suelo de ${c})</li>`);
      }
    }
    return lines.join('');
  }

  async function showResult(r, player) {
    const pace = PACE_MS[cfg.pace] ?? 5000;
    const auto = player.isBot && pace > 0 ? pace : 0;
    const showOps = player.isBot || humansCount() > 1;
    // 1) carta de tirada
    await showCard({
      kind: `Carta de ${esc(player.name)}`,
      body: `${showOps ? `<div class="ops"><b>${esc(player.name)}:</b> ${esc(opsText(r.ops))}</div>` : ''}
        <h3>${esc(r.turnCard.title)}</h3><p>${esc(r.turnCard.text)}</p>
        ${movesTable(E.summarizeMoves(r.turnEvents))}${listOf(eventLines(r.turnEvents))}`,
      auto,
      onShow: () => animateTo(pricesAfter(r.turnEvents, display)),
    });
    // 2) carta de fin de ronda + resumen de la ronda (siempre hay que tocar para seguir)
    if (r.roundCard) {
      const sm = r.roundSummary;
      await showCard({
        kind: `Fin de la ronda ${sm.round}`, round: true,
        body: `<h3>${esc(r.roundCard.title)}</h3><p>${esc(r.roundCard.text)}</p>
          ${movesTable(sm.roundMoves)}${listOf(eventLines(r.roundEvents))}
          <h4>Resumen de la ronda ${sm.round}</h4>
          ${movesTable(G.companies.map((c, ci) => ({ ci, from: sm.start[ci], to: sm.end[ci] })))}
          <div class="feed">${sm.feed.map((f) => `<div><b>${esc(G.players[f.pid].name)}</b> · ${esc(opsText(f.ops))}<br>
            Carta <i>${esc(f.title)}</i>: ${movesInline(f.moves)}</div>`).join('')}</div>`,
        auto: 0,
        onShow: () => animateTo(G.companies.map((c) => c.price)),
      });
    }
    display = G.companies.map((c) => c.price);
    if (G.phase !== 'ended') renderGame();
  }

  const listOf = (lines) => (lines ? `<ul>${lines}</ul>` : '');

  function showCard({ kind, body, round, auto, onShow }) {
    return new Promise((resolve) => {
      openSheet(`<div class="card ${round ? 'round' : ''}">
        <div class="kind">${kind}</div>
        ${body}
        <button class="go" id="ok">Continuar</button>
        ${auto ? `<div class="auto">Sigue solo en ${Math.round(auto / 1000)} s</div>` : ''}
      </div>`);
      setTimeout(onShow, 250);
      let done = false;
      const finish = () => { if (done) return; done = true; closeSheet(); resolve(); };
      document.getElementById('ok').onclick = finish;
      if (auto) setTimeout(finish, auto);
    });
  }

  function askChoice(card) {
    return new Promise((resolve) => {
      const picks = {};
      const draw = () => {
        const used = new Set(Object.values(picks));
        const complete = card.choices.every((c) => picks[c.key] !== undefined);
        openSheet(`<div class="card">
          <div class="kind">Carta con elección</div>
          <h3>${esc(card.title)}</h3>
          <p>${esc(card.text)}</p>
          ${card.choices.map((c) => `<div class="picklabel">${esc(c.label)}</div>
            <div class="pickgrid">${G.companies.map((co, ci) => `<button data-k="${c.key}" data-ci="${ci}" style="background:${co.color};color:${co.text}"
              class="${picks[c.key] === ci ? 'on' : ''}" ${(used.has(ci) && picks[c.key] !== ci) || (card.fixed || []).includes(ci) ? 'disabled' : ''}>${co.short}<br><small>${fmt(co.price)}</small></button>`).join('')}</div>`).join('')}
          <button class="go" id="ok" ${complete ? '' : 'disabled style="opacity:.4"'}>Aplicar carta</button>
        </div>`);
        sheet.querySelectorAll('[data-k]').forEach((b) => (b.onclick = () => { picks[b.dataset.k] = +b.dataset.ci; draw(); }));
        document.getElementById('ok').onclick = () => { if (complete) { closeSheet(); resolve(picks); } };
      };
      draw();
    });
  }

  function showMenu() {
    openSheet(`<div class="card"><div class="kind">Menú</div><h3>Partida en pausa</h3>
      <button class="go" id="m-rules" style="margin-bottom:8px">Cómo se juega</button>
      <button class="go" id="m-log" style="margin-bottom:8px">Ver historial</button>
      <button class="go" id="m-theme" style="margin-bottom:8px">${cfg.theme === 'dark' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}</button>
      <button class="go" id="m-exit" style="margin-bottom:8px;background:#7a2a2d">Salir al menú (se guarda)</button>
      <button class="go" id="m-close">Volver</button></div>`);
    document.getElementById('m-close').onclick = closeSheet;
    document.getElementById('m-rules').onclick = showHowTo;
    document.getElementById('m-theme').onclick = () => { cfg.theme = cfg.theme === 'dark' ? 'light' : 'dark'; storeCfg(); applyTheme(); closeSheet(); renderGame(); };
    document.getElementById('m-log').onclick = () => {
      openSheet(`<div class="card"><div class="kind">Historial</div><h3>Últimos movimientos</h3>
        <div class="loglist">${G.log.slice().reverse().map((l) => `<div>${esc(l)}</div>`).join('')}</div>
        <button class="go" id="ok">Cerrar</button></div>`);
      document.getElementById('ok').onclick = closeSheet;
    };
    document.getElementById('m-exit').onclick = () => { closeSheet(); save(); location.reload(); };
  }

  // ======================= RELOJ =======================
  function clockText() {
    if (!G || !G.endsAt) return '';
    const ms = Math.max(0, G.endsAt - Date.now());
    const m = Math.floor(ms / 60000), s = Math.floor((ms % 60000) / 1000);
    return ms === 0 ? 'Última carta' : `${m}:${String(s).padStart(2, '0')}`;
  }
  function startTimer() {
    stopTimer();
    if (G.settings.mode !== 'time') return;
    timerId = setInterval(() => { const el = document.getElementById('clock'); if (el) el.textContent = clockText(); }, 1000);
  }
  function stopTimer() { if (timerId) clearInterval(timerId); timerId = null; }

  // ======================= FINAL =======================
  function renderFinal() {
    stopTimer();
    const rk = E.ranking(G);
    const hist = [G.companies.map(() => G.settings.startPrice), ...G.history];
    const W = 320, H = 200, n = Math.max(1, hist.length - 1);
    const x = (i) => (i / n) * (W - 20) + 10;
    const y = (v) => H - 10 - ((v - 100) / 2400) * (H - 20);
    const paths = G.companies.map((c, ci) => `<polyline fill="none" stroke="${c.color}" stroke-width="2" points="${hist.map((h, i) => `${x(i)},${y(h[ci])}`).join(' ')}"/>`).join('');
    app.innerHTML = `<div class="final">
      <h1 class="logo">Fin de la partida</h1>
      <p class="tagline">${G.round - 1} rondas · ${G.cardsDrawn} cartas</p>
      ${rk.map((r, i) => `<div class="rank ${i === 0 ? 'first' : ''}"><span>${i + 1}. ${esc(r.name)}</span><span>${fmt(r.wealth)} €</span></div>`).join('')}
      <h2 style="font-size:14px;color:var(--muted);margin:20px 0 8px">Evolución de las acciones</h2>
      <svg class="chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">
        <line x1="10" x2="${W - 10}" y1="${y(1000)}" y2="${y(1000)}" stroke="rgba(232,183,74,.4)" stroke-dasharray="4 4"/>${paths}</svg>
      <div class="legend">${G.companies.map((c) => `<span><i style="background:${c.color}"></i>${c.short} ${fmt(c.price)}</span>`).join('')}</div>
      <button class="primary" id="again">Jugar otra vez</button>
      <button class="secondary" id="home">Menú principal</button>
    </div>`;
    document.getElementById('again').onclick = startGame;
    document.getElementById('home').onclick = () => { localStorage.removeItem(SAVE_KEY); renderSetup(); };
  }

  // ======================= HOJA =======================
  function openSheet(html, opts = {}) {
    sheet.innerHTML = html;
    sheet.classList.toggle('center', !!opts.center);
    sheet.classList.remove('hidden');
  }
  function closeSheet() { sheet.classList.add('hidden'); sheet.innerHTML = ''; }

  window.addEventListener('resize', () => { if (G && G.phase !== 'ended' && app.querySelector('.game')) renderGame(); });
  renderSetup();
})();
