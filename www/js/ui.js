/* Interfaz del juego: configuración, tablero, compra/venta, cartas, turnos de bots y final. */
(function () {
  const E = window.BolsaEngine;
  const Bots = window.BolsaBots;
  const SAVE_KEY = 'bolsa.partida.v4';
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

  // ======================= ESTADÍSTICAS (solo en este móvil) =======================
  const STATS_KEY = 'bolsa.stats.v1';
  const loadStats = () => { try { return JSON.parse(localStorage.getItem(STATS_KEY)) || null; } catch (e) { return null; } };
  function getStats() {
    return Object.assign({ players: {}, best: null, games: [], total: 0 }, loadStats() || {});
  }
  function recordGame() {
    if (!G || G.statsSaved) return;
    const st = getStats();
    const rk = E.ranking(G);
    const date = new Date().toISOString();
    rk.forEach((r, pos) => {
      const pl = G.players[r.id];
      if (pl.isBot) return;
      const ps = st.players[pl.name] || (st.players[pl.name] = { played: 0, won: 0, best: 0, sum: 0, podiums: 0 });
      ps.played += 1;
      if (pos === 0) ps.won += 1;
      if (pos < 3) ps.podiums += 1;
      ps.sum += r.wealth;
      ps.best = Math.max(ps.best, r.wealth);
      ps.last = date;
      if (!st.best || r.wealth > st.best.value) st.best = { name: pl.name, value: r.wealth, date };
    });
    st.total += 1;
    st.games.unshift({ date, rounds: G.round - 1, companies: G.companies.length, ranking: rk.map((r) => ({ name: r.name, wealth: r.wealth, bot: G.players[r.id].isBot })) });
    st.games = st.games.slice(0, 20);
    localStorage.setItem(STATS_KEY, JSON.stringify(st));
    G.statsSaved = true;
    save();
  }
  const fmtDate = (iso) => new Date(iso).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });

  function showStats() {
    const st = getStats();
    const names = Object.keys(st.players).sort((a, b) => st.players[b].won - st.players[a].won || st.players[b].played - st.players[a].played);
    openSheet(`<div class="card"><div class="kind">Guardado en este móvil</div><h3>Récords</h3>
      ${st.best ? `<div class="bestbox">🏆 Mayor fortuna: <b>${fmt(st.best.value)} €</b><br>${esc(st.best.name)} · ${fmtDate(st.best.date)}</div>` : '<p>Aún no hay partidas terminadas.</p>'}
      ${names.length ? `<h4>Jugadores</h4><table class="stats"><tr><th></th><th>Partidas</th><th>Ganadas</th><th>Mejor</th><th>Media</th></tr>
        ${names.map((n) => { const p = st.players[n]; return `<tr><td>${esc(n)}</td><td>${p.played}</td><td>${p.won} <small>(${Math.round((p.won / p.played) * 100)} %)</small></td><td>${fmt(p.best)}</td><td>${fmt(Math.round(p.sum / p.played / 100) * 100)}</td></tr>`; }).join('')}</table>` : ''}
      ${st.games.length ? `<h4>Últimas partidas</h4><div class="ranklist">${st.games.slice(0, 8).map((g) => `<div><span>${fmtDate(g.date)} · ${g.rounds} rondas</span><b>🏆 ${esc(g.ranking[0].name)}</b></div>`).join('')}</div>` : ''}
      <div class="stack" style="margin-top:12px">
        <button class="primary" id="ok">Cerrar</button>
        ${st.total ? '<button class="secondary danger" id="wipe">Borrar estadísticas</button>' : ''}
      </div></div>`, { center: true });
    document.getElementById('ok').onclick = closeSheet;
    const wipe = document.getElementById('wipe');
    if (wipe) wipe.onclick = () => {
      if (wipe.dataset.sure) { localStorage.removeItem(STATS_KEY); closeSheet(); toast('Estadísticas borradas'); return; }
      wipe.dataset.sure = '1'; wipe.textContent = '¿Seguro? Toca otra vez para borrar';
    };
  }

  // Resumen de la partida para compartir (WhatsApp u otras apps)
  function shareText() {
    const rk = E.ranking(G);
    const medals = ['🥇', '🥈', '🥉'];
    return [
      `📈 *La Bolsa* · partida de ${G.round - 1} rondas con ${G.companies.length} empresas`,
      '',
      ...rk.map((r, i) => `${medals[i] || `${i + 1}.`} ${r.name}${G.players[r.id].isBot ? ' 🤖' : ''}: ${fmt(r.wealth)} €`),
      '',
      'Cotizaciones finales: ' + G.companies.map((c) => `${c.short} ${fmt(c.price)}`).join(' · '),
      '',
      `¿Quién se atreve con la revancha? 🎲`,
    ].join('\n');
  }
  function shareWhatsApp() {
    const text = shareText();
    window.location.href = 'https://wa.me/?text=' + encodeURIComponent(text);
  }
  async function copyShare() {
    try { await navigator.clipboard.writeText(shareText()); toast('Resumen copiado'); }
    catch (e) { toast('No se ha podido copiar'); }
  }

  // ======================= CONFIGURACIÓN =======================
  const defaultCfg = () => ({
    players: [
      { name: 'Jugador 1', type: 'human' },
      { name: 'Bot Lola', type: 'normal' },
      { name: 'Bot Paco', type: 'normal' },
      { name: 'Bot Rita', type: 'facil' },
    ],
    mode: 'rounds', roundLimit: 10, timeLimitMin: 30, floorPay: 200, roundCards: true, startCash: 3000,
    theme: 'light', pace: 'normal', numCompanies: 6,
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

  function greeting() {
    const me = cfg.players.find((p) => p.type === 'human');
    if (!me || !me.name) return '';
    const ps = getStats().players[me.name.trim()];
    if (!ps) return `<p class="hello">Hola, ${esc(me.name)} 👋</p>`;
    return `<p class="hello">Hola, ${esc(me.name)} 👋 · ${ps.won} de ${ps.played} partidas ganadas</p>`;
  }

  function renderSetup() {
    stopTimer();
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(SAVE_KEY)); } catch (e) { saved = null; }
    const canResume = saved && saved.phase !== 'ended' && saved.version === 4;
    const seg = (name, opts, val) => `<div class="seg" data-seg="${name}">${opts.map(([v, l]) => `<button data-v="${v}" class="${String(v) === String(val) ? 'on' : ''}">${l}</button>`).join('')}</div>`;
    app.innerHTML = `
      <div class="setup">
        <h1 class="brand"><img src="img/logo.png" alt="La Bolsa"></h1>
        <p class="tagline">Compra, vende y aguanta el lunes negro.</p>
        ${greeting()}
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
          <h2>Empresas en el tablero</h2>
          ${seg('numCompanies', [[4, '4'], [5, '5'], [6, '6'], [7, '7'], [8, '8'], [9, '9'], [10, '10']], cfg.numCompanies)}
          <div class="legend">${E.Cards.COMPANIES.slice(0, cfg.numCompanies).map((c) => `<span><i style="background:${c.color}"></i>${esc(c.name)}</span>`).join('')}</div>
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
          <div class="field"><label>Si una acción cae por debajo de 100, se paga por acción</label></div>
          ${seg('floorPay', [[200, '200 ★'], [500, '500'], [1000, '1.000'], ['drop', 'Lo que baje']], cfg.floorPay)}
          <div class="rules">★ recomendado. «Lo que baje»: si está en 100 y baja 1.000, se pagan 1.000 por acción. Si no hay dinero, se venden primero esas acciones a 100 y después las demás.</div>
          <div class="field"><label>Carta de mercado al final de cada ronda</label></div>
          ${seg('roundCards', [[1, 'Sí'], [0, 'No']], cfg.roundCards ? 1 : 0)}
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
        <button class="secondary" id="stats">🏆 Récords y estadísticas</button>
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
      const v = b.dataset.v;
      cfg[key] = ['mode', 'theme', 'pace'].includes(key) ? v : key === 'roundCards' ? v === '1' : key === 'floorPay' && v === 'drop' ? 'drop' : +v;
      storeCfg(); applyTheme(); renderSetup();
    })));
    document.getElementById('start').onclick = startGame;
    document.getElementById('howto').onclick = showHowTo;
    document.getElementById('stats').onclick = showStats;
    const resume = document.getElementById('resume');
    if (resume) resume.onclick = () => { G = saved; runGame(); };
  }
  function storeCfg() { localStorage.setItem(CFG_KEY, JSON.stringify(cfg)); }

  function showHowTo() {
    openSheet(`<div class="card"><div class="kind">Reglas</div><h3>Cómo se juega</h3>
      <ul>
        <li>Hay de 4 a 10 empresas. Cada acción vale entre <b>100</b> y <b>2.500</b> y todas empiezan en 1.000.</li>
        <li><b>1. Comprar / vender:</b> al precio del tablero, viendo las acciones y el dinero de todos en la tabla.</li>
        <li><b>2. Girar carta:</b> la carta mueve las acciones. Si no hay que elegir nada, se aplica sola.</li>
        <li><b>3. Elegir:</b> si la carta tiene un <b>Elige ⬇</b>, decides qué acción sube o baja (no puede ser una que ya nombra la carta).</li>
        <li>▲ sube, ▼ baja, ×2 se dobla, ½ se divide entre 2 redondeando a la baja (1.500 → 700). <b>Todas las demás</b>: bajan todas menos la que nombra la carta.</li>
        <li>Cuando todos han jugado, sale la <b>carta de mercado</b> (dividendos, lunes negro, Hacienda…), si está activada, y un resumen de la ronda.</li>
        <li><b>Suelo:</b> si una acción tiene que bajar de 100, se queda en 100 y cada dueño paga por acción lo que se haya elegido (200 recomendado, 500, 1.000 o lo que baje). Si no tiene dinero, vende primero esas acciones a 100 y después las demás.</li>
        <li><b>Techo:</b> lo que una acción suba por encima de 2.500 lo cobras por cada acción que tengas.</li>
        <li>Gana quien tenga más dinero sumando el valor de sus acciones.</li>
      </ul><button class="primary" id="ok">Entendido</button></div>`, { center: true });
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
      floorPay: cfg.floorPay, roundCards: cfg.roundCards, startCash: cfg.startCash, numCompanies: cfg.numCompanies,
    }, players);
    lastHuman = null;
    save();
    showDraw().then(runGame);
  }

  // Sorteo de quién empieza: los nombres van pasando y se para en el sorteado.
  function showDraw() {
    const names = G.players.map((p) => `${p.isBot ? '🤖' : '🙂'} ${esc(p.name)}`);
    if (names.length < 2) return Promise.resolve();
    return new Promise((resolve) => {
      openSheet(`<div class="card draw"><div class="kind">Sorteo</div><h3>¿Quién empieza?</h3>
        <div class="drawname" id="dn">${names[0]}</div>
        <div id="order" class="order hidden">Orden de juego: ${names.join(' → ')}</div>
        <button class="primary hidden" id="ok">¡A jugar!</button></div>`, { center: true });
      const dn = document.getElementById('dn');
      // el sorteado ya es el jugador 0; damos 2-3 vueltas y paramos en él
      const total = names.length * 3;
      let k = 0;
      const tick = () => {
        k++;
        dn.innerHTML = names[k % names.length];
        if (k < total) setTimeout(tick, 60 + k * 6);
        else {
          dn.innerHTML = `Empieza ${names[0]}`;
          dn.classList.add('win');
          document.getElementById('order').classList.remove('hidden');
          const ok = document.getElementById('ok');
          ok.classList.remove('hidden');
          ok.onclick = () => { closeSheet(); resolve(); };
        }
      };
      setTimeout(tick, 300);
    });
  }

  // ======================= PARTIDA =======================
  function humansCount() { return G.players.filter((p) => !p.isBot).length; }

  // ======================= BUCLE DE LA PARTIDA =======================
  // Orden de cada turno: 1) girar carta  2) elegir (si la carta lo pide) y aplicarla  3) comprar/vender  4) terminar.
  let panel = null;      // { html: () => string, bind: () => void } del panel inferior
  let waitResolve = null;
  let waitId = 0;
  const waitFor = () => new Promise((r) => { waitId++; waitResolve = r; });
  const release = (v) => { if (waitResolve) { const r = waitResolve; waitResolve = null; r(v); } };
  // Avance automático que solo suelta la espera en la que se programó.
  const autoRelease = (ms) => { const id = waitId; setTimeout(() => { if (id === waitId) release(); }, ms); };

  async function runGame() {
    display = G.companies.map((c) => c.price);
    startTimer();
    let lastHumanTurn = null;
    while (G.phase !== 'ended') {
      const p = G.players[G.current];
      // 1) Comprar / vender y girar carta
      if (G.phase === 'trade') {
        if (p.isBot) {
          setPanel(() => `<div class="turnbox">${steps(1)}<div class="bigturn">🤖 ${esc(p.name)}</div><p class="hint">Comprando y vendiendo…</p></div>`);
          await sleep(500);
          Bots.playTrades(G);
          display = G.companies.map((c) => c.price);
          setPanel(() => `<div class="turnbox">${steps(2)}<div class="bigturn">🤖 ${esc(p.name)}</div>
            <div class="ops">${esc(opsText(G.turnOps))}</div><p class="hint">Girando carta…</p></div>`);
          await sleep(PACE_MS[cfg.pace] ? Math.min(1500, PACE_MS[cfg.pace] / 2) : 1200);
        } else {
          if (humansCount() > 1 && lastHumanTurn !== p.id) {
            setPanel(passPanel(p), () => { document.getElementById('go').onclick = () => release(); });
            await waitFor();
          }
          lastHumanTurn = p.id;
          setPanel(() => tradePanel(p), () => bindTrade(p));
          await waitFor();
        }
        E.startTurn(G);
        save();
      }
      // 2) Carta girada: elegir si toca y aplicarla
      if (G.phase === 'card') {
        const desc = E.pendingCard(G);
        let picks = null;
        if (desc.choices) {
          if (p.isBot) picks = Bots.choosePicks(G, G.current);
          else picks = await askPicks(p, desc);
        }
        E.playCard(G, picks);
        save();
      }
      // 3) Resultado de la carta y paso al siguiente jugador
      if (G.phase === 'played') {
        const pace = p.isBot ? (PACE_MS[cfg.pace] ?? 5000) : 0;
        setPanel(resultPanel(p, pace), () => { document.getElementById('next').onclick = () => release(); });
        setTimeout(() => animateTo(G.companies.map((c) => c.price)), 200);
        const w = waitFor();
        if (pace) autoRelease(pace);
        await w;
        display = G.companies.map((c) => c.price);
        const r = E.endTurn(G);
        save();
        if (r.roundEnd) { setPanel(() => ''); await showRoundEnd(r); }
        display = G.companies.map((c) => c.price);
      }
    }
    save();
    renderFinal();
  }

  function setPanel(html, bind) {
    panel = { html, bind: bind || (() => {}) };
    renderGame();
  }

  // ======================= PANTALLA DE JUEGO =======================
  function renderGame() {
    if (!G) return;
    const p = G.players[G.current];
    const n = G.companies.length;
    const progress = G.settings.mode === 'time'
      ? `<span id="clock">${clockText()}</span>`
      : `Ronda ${Math.min(G.round, G.settings.roundLimit)}/${G.settings.roundLimit}`;
    const axis = [2500, 2000, 1500, 1000, 500, 100].map((v) => `<span style="bottom:${((v / 100 - 1) / 25) * 100 + 2}%">${v >= 1000 ? v / 1000 + 'k' : v}</span>`).join('');
    const trackH = Math.max(180, Math.min(300, Math.round(window.innerHeight * 0.24)));
    app.innerHTML = `
      <div class="game" style="--track-h:${trackH}px;--n:${n}">
        <div class="topbar">
          <button id="menu" aria-label="Menú">☰</button>
          <div class="who">${progress} · ${p.isBot ? '🤖' : '🙂'} ${esc(p.name)}</div>
          ${peekLeft().length ? `<button id="peek" class="peekbtn" aria-label="Próximas cartas">👁 ${peekLeft().length}</button>` : '<div></div>'}
        </div>
        <div class="board ${n > 7 ? 'dense' : ''}">
          <div></div>
          ${G.companies.map((c, i) => `<div class="head" style="background:${c.color};color:${c.text || '#111'}">${c.short}<small id="pr${i}">${fmt(display[i])}</small></div>`).join('')}
          <div class="axis">${axis}</div>
          ${G.companies.map((c, i) => `<div class="track" id="tr${i}"><div class="mid"></div>
            <div class="marker" id="mk${i}" style="background:${c.color};bottom:${((display[i] / 100 - 1) / 25) * 100}%"></div></div>`).join('')}
        </div>
        ${matrixHtml()}
        <div class="panel-area">${panel ? panel.html() : ''}</div>
      </div>`;
    document.getElementById('menu').onclick = showMenu;
    const pk = document.getElementById('peek');
    if (pk) pk.onclick = showPeek;
    app.querySelectorAll('[data-pl]').forEach((b) => (b.onclick = () => showPortfolio(G.players[+b.dataset.pl])));
    if (panel) panel.bind();
  }

  // Información privilegiada: cartas que se enseñaron y aún no han salido.
  function peekLeft() {
    if (!G.peek) return [];
    const gone = G.cardsDrawn - G.peek.at;
    return G.peek.cards.slice(Math.max(0, gone));
  }
  function peekList(cards) {
    return `<ol class="peeklist">${cards.map((c) => `<li><b>${esc(c.title)}</b><br>${c.items.map((it) => {
      const o = itemOp(it);
      const t = it.choose ? '<span class="choose small">a elegir</span>' : it.ci !== null && it.ci !== undefined ? chipSmall(it.ci) : `<i>${esc(it.groupLabel || '')}</i>`;
      return `<span class="pk ${o.cls}">${o.ico} ${o.txt.replace(/^(Sube|Baja) /, '')} ${t}</span>`;
    }).join(' ')}</li>`).join('')}</ol>`;
  }
  const chipSmall = (ci) => { const c = G.companies[ci]; return `<span class="tk" style="background:${c.color};color:${c.text}">${c.short}</span>`; };
  function showPeek() {
    openSheet(`<div class="card"><div class="kind">Información privilegiada</div><h3>Próximas cartas</h3>
      ${peekList(peekLeft())}<button class="primary" id="ok">Cerrar</button></div>`, { center: true });
    document.getElementById('ok').onclick = closeSheet;
  }

  // Tabla con las acciones y el dinero de todos los jugadores.
  function matrixHtml() {
    return `<div class="matrix ${G.companies.length > 7 ? 'dense' : ''}">
      <table>
        <thead><tr><th class="pn"></th>${G.companies.map((c) => `<th><span class="tk" style="background:${c.color};color:${c.text}">${c.short}</span></th>`).join('')}<th class="money">Dinero<br>Total</th></tr></thead>
        <tbody>${G.players.map((pl) => `<tr data-pl="${pl.id}" class="${pl.id === G.current ? 'turn' : ''}">
          <td class="pn">${pl.isBot ? '🤖' : '🙂'} ${esc(pl.name)}</td>
          ${pl.shares.map((q) => `<td class="${q ? 'has' : 'zero'}">${q || '·'}</td>`).join('')}
          <td class="money"><b>${fmt(pl.cash)}</b><br><span>${fmt(E.wealth(G, pl))}</span></td></tr>`).join('')}</tbody>
      </table>
    </div>`;
  }

  const steps = (k) => `<div class="steps">${['Comprar / vender', 'Girar carta', 'Elegir'].map((t, i) =>
    `<span class="${i + 1 < k ? 'done' : i + 1 === k ? 'now' : ''}">${i + 1}. ${t}</span>`).join('')}</div>`;

  function passPanel(p) {
    return () => `<div class="turnbox">
      <div class="bigturn">Turno de <b>${esc(p.name)}</b></div>
      <p class="hint">Pásale el móvil a ${esc(p.name)}.</p>
      <button class="primary" id="go">Soy ${esc(p.name)}, empezar</button>
    </div>`;
  }

  // Resultado de la carta del turno: la carta grande con lo que ha cambiado.
  function resultPanel(p, pace) {
    return () => {
      const lp = G.lastPlay;
      const picks = Object.fromEntries((lp.card.items || []).filter((i) => i.choose).map((i) => [i.choose, i.ci]));
      const next = G.players[(G.current + 1) % G.players.length];
      return `<div class="turnbox">
        ${G.turnOps && G.turnOps.length ? `<div class="ops"><b>${esc(p.name)}</b> · ${esc(opsText(G.turnOps))}</div>` : ''}
        ${cardBox(lp.card, { owner: p.name, picks, moves: lp.moves })}
        ${listOf(eventLines(lp.events || []))}
        <button class="primary" id="next">${G.current === G.players.length - 1 ? 'Fin de la ronda' : `Turno de ${esc(next.name)}`} ➜</button>
        ${pace ? `<div class="auto">Sigue solo en ${Math.round(pace / 1000)} s</div>` : ''}
      </div>`;
    };
  }

  // Icono y texto corto de un movimiento de carta.
  function itemOp(it) {
    switch (it.op) {
      case 'add': return it.value > 0 ? { cls: 'up', ico: '▲', txt: `Sube ${fmt(it.value)}` } : { cls: 'down', ico: '▼', txt: `Baja ${fmt(-it.value)}` };
      case 'mul': return { cls: 'up', ico: '×' + String(it.value).replace('.', ','), txt: it.value === 2 ? 'Se dobla' : `×${String(it.value).replace('.', ',')}` };
      case 'div': return { cls: 'down', ico: '½', txt: 'Se divide entre 2' };
      case 'set': return { cls: '', ico: '=', txt: `Vuelve a ${fmt(it.value)}` };
      case 'toward': return { cls: '', ico: '↔', txt: `Se acercan ${fmt(it.value)} a 1.000` };
      case 'dividend': return { cls: 'up', ico: '💰', txt: `Pagan ${fmt(it.value)} € por acción` };
      case 'dividendPct': return { cls: 'up', ico: '💰', txt: `Pagan el ${it.value} % de su precio por acción` };
      case 'tax': return { cls: 'down', ico: '🏛', txt: `Cada jugador paga el ${it.value} % de su dinero` };
      case 'bonus': return { cls: 'up', ico: '🎁', txt: `Cada jugador recibe ${fmt(it.value)} €` };
      case 'peek': return { cls: '', ico: '👁', txt: `Todos veis las próximas ${it.value} cartas` };
      default: return { cls: '', ico: '•', txt: it.text };
    }
  }
  const GROUP = { all: 'Todas', others: 'Todas las demás', highest: 'La más cara', lowest: 'La más barata', top3: 'Las 3 más caras', bottom3: 'Las 3 más baratas', atFloor: 'Las que están en 100', atCeil: 'Las que están en 2.500' };
  const chip = (ci) => { const c = G.companies[ci]; return `<span class="tk big" style="background:${c.color};color:${c.text}">${c.short}</span>`; };

  // Carta grande con sus movimientos. picks: elecciones actuales; pickable: mostrar selectores.
  function cardBox(desc, { owner, picks, pickable, moves, kind } = {}) {
    const rows = desc.items.map((it) => {
      const o = itemOp(it);
      let target;
      if (it.choose) {
        const sel = picks && picks[it.choose] !== undefined ? picks[it.choose] : null;
        target = sel !== null ? chip(sel) : '<span class="choose">Elige ⬇</span>';
      } else if (it.ci !== null && it.ci !== undefined) target = chip(it.ci);
      else if (it.group) target = `<span class="grp">${it.groupLabel ? it.groupLabel.charAt(0).toUpperCase() + it.groupLabel.slice(1) : (GROUP[it.group] || it.group)}</span>`;
      else target = '';
      let picker = '';
      if (pickable && it.choose) {
        const used = Object.entries(picks).filter(([k]) => k !== it.choose).map(([, v]) => v);
        picker = `<div class="pickgrid">${G.companies.map((c, ci) => {
          const off = desc.fixed.includes(ci) || used.includes(ci);
          return `<button data-k="${it.choose}" data-ci="${ci}" class="${picks[it.choose] === ci ? 'on' : ''}" style="background:${c.color};color:${c.text}" ${off ? 'disabled' : ''}>${c.short}<small>${fmt(c.price)}</small></button>`;
        }).join('')}</div>`;
      }
      return `<div class="crow ${o.cls}"><span class="ico">${o.ico}</span><span class="what">${o.txt}</span>${target}</div>${picker}`;
    }).join('');
    return `<div class="tcard ${desc.deck === 'round' ? 'roundcard' : ''} ${animKey((desc.deck || 'c') + G.cardsDrawn)}">
      <div class="tc-kind">${kind || (owner ? `Carta de ${esc(owner)}` : 'Carta')}</div>
      <div class="tc-title">${esc(desc.title)}</div>
      ${rows}
      ${moves ? `<div class="tc-moves">${movesTable(moves)}</div>` : ''}
    </div>`;
  }

  function askPicks(p, desc) {
    const picks = {};
    return new Promise((resolve) => {
      const html = () => {
        const complete = desc.choices.every((c) => picks[c.key] !== undefined);
        return `<div class="turnbox">${steps(3)}
          ${cardBox(desc, { owner: p.name, picks, pickable: true })}
          <p class="hint">${desc.choices.map((c) => esc(c.label)).join(' · ')}</p>
          <button class="primary" id="apply" ${complete ? '' : 'disabled'}>${complete ? 'Aplicar carta' : 'Elige las acciones de la carta'}</button>
        </div>`;
      };
      const bind = () => {
        app.querySelectorAll('[data-k]').forEach((b) => (b.onclick = () => { picks[b.dataset.k] = +b.dataset.ci; renderGame(); }));
        const ap = document.getElementById('apply');
        ap.onclick = () => { if (desc.choices.every((c) => picks[c.key] !== undefined)) resolve({ ...picks }); };
      };
      setPanel(html, bind);
    });
  }

  // Carta ya jugada en este turno, en formato compacto: qué ha salido y cómo han quedado las acciones.
  function lastPlayBox() {
    const lp = G.lastPlay;
    if (!lp || lp.pid !== G.current) return '';
    return `<div class="played ${animKey('p' + G.cardsDrawn)}">
      <div class="tc-kind">Carta de ${esc(G.players[lp.pid].name)}</div>
      <div class="pl-title">${esc(lp.card.title)}</div>
      <div class="pl-moves">${lp.moves.map((m) => {
        const c = G.companies[m.ci]; const d = m.to - m.from;
        return `<span class="mv"><span class="tk" style="background:${c.color};color:${c.text}">${c.short}</span>
          ${fmt(m.from)} → <b>${fmt(m.to)}</b> <span class="${d > 0 ? 'up' : d < 0 ? 'down' : ''}">${d > 0 ? '▲' : d < 0 ? '▼' : '='}${d ? fmt(Math.abs(d)) : ''}</span></span>`;
      }).join('') || 'Sin cambios'}</div>
    </div>` + listOf(eventLines(lp.events || []));
  }

  // Devuelve 'anim' solo la primera vez que se pinta un elemento con esa clave (evita repetir la animación).
  const animated = new Set();
  function animKey(k) { if (animated.has(k)) return ''; animated.add(k); return 'anim'; }

  function botPanel(p, pace) {
    return () => `<div class="turnbox">
      ${lastPlayBox()}
      <div class="ops"><b>${esc(p.name)}</b> · ${esc(opsText(G.turnOps))}</div>
      <button class="primary" id="next">Continuar</button>
      ${pace ? `<div class="auto">Sigue solo en ${Math.round(pace / 1000)} s</div>` : ''}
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
    if (!ops || !ops.length) return 'No compra ni vende.';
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

  function showPortfolio(pl) {
    openSheet(`<div class="card"><div class="kind">Cartera</div><h3>${pl.isBot ? '🤖 ' : ''}${esc(pl.name)}</h3>
      <div class="pf light">${portfolioHtml(pl)}</div><button class="primary" id="ok">Cerrar</button></div>`);
    document.getElementById('ok').onclick = closeSheet;
  }

  function tradePanel(p) {
    const stockValue = p.shares.reduce((sum, q, ci) => sum + q * G.companies[ci].price, 0);
    const stepOpts = [[1, '1'], [5, '5'], [10, '10'], [50, '50'], ['all', 'Todo']];
    return `<div class="turnbox">${steps(1)}
      <div class="summary">
        <div><span>Tu dinero</span><b>${fmt(p.cash)} €</b></div>
        <div><span>Tus acciones</span><b>${fmt(stockValue)} €</b></div>
        <div><span>Total</span><b>${fmt(p.cash + stockValue)} €</b></div>
      </div>
      <div class="stepbar"><span>Cantidad</span><div class="seg">${stepOpts.map(([v, l]) => `<button data-step="${v}" class="${String(step) === String(v) ? 'on' : ''}">${l}</button>`).join('')}</div></div>` +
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
      }).join('') +
      `<button class="primary endturn" id="endturn">🂠 Girar carta</button></div>`;
  }

  function bindTrade(p) {
    const act = (fn) => { try { fn(); save(); renderGame(); } catch (e) { toast(e.message); } };
    app.querySelectorAll('[data-b]').forEach((b) => (b.onclick = () => act(() => E.buy(G, p.id, +b.dataset.b, +b.dataset.q))));
    app.querySelectorAll('[data-s]').forEach((b) => (b.onclick = () => act(() => E.sell(G, p.id, +b.dataset.s, +b.dataset.q))));
    app.querySelectorAll('[data-step]').forEach((b) => (b.onclick = () => { step = b.dataset.step === 'all' ? 'all' : +b.dataset.step; renderGame(); }));
    document.getElementById('endturn').onclick = () => release();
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
        const sold = (ev.sold || []).map((x) => `${x.qty} ${G.companies[x.ci].short}`).join(', ');
        lines.push(`<li class="neg">${esc(pl)} paga ${fmt(ev.amount)} € (${fmt(ev.perShare)} por acción de ${c} bajo 100)` +
          (sold ? ` · vende ${sold} para pagar` : '') + (ev.forgiven ? ` · le faltan ${fmt(ev.forgiven)} € que se le perdonan` : '') + '</li>');
      }
    }
    return lines.join('');
  }
  const listOf = (lines) => (lines ? `<ul class="evs">${lines}</ul>` : '');

  // Fin de ronda: carta especial + resumen (siempre hay que tocar para seguir).
  // Fin de ronda, sencillo: la carta de mercado (si hay), cómo quedan las acciones y la clasificación.
  function showRoundEnd(r) {
    const sm = r.roundSummary;
    const rk = E.ranking(G);
    const peekEv = (r.roundEvents || []).find((e) => e.type === 'peek');
    if (peekEv) { G.peek = { at: G.cardsDrawn, cards: peekEv.cards }; save(); }
    return new Promise((resolve) => {
      openSheet(`<div class="card roundend">
        <div class="kind">Fin de la ronda ${sm.round}</div>
        ${r.roundCard ? cardBox(r.roundCard, { kind: 'Carta de mercado' }) + listOf(eventLines(r.roundEvents)) : ''}
        ${peekEv ? `<h4>👁 Las próximas ${peekEv.cards.length} cartas</h4>${peekList(peekEv.cards)}<p class="hint">Puedes volver a verlas con el botón 👁 de arriba.</p>` : ''}
        <h4>Así quedan las acciones</h4>
        <div class="pricegrid">${G.companies.map((c, ci) => {
          const d = sm.end[ci] - sm.start[ci];
          return `<div><span class="tk" style="background:${c.color};color:${c.text}">${c.short}</span><b>${fmt(sm.end[ci])}</b>
            <span class="${d > 0 ? 'up' : d < 0 ? 'down' : 'flat'}">${d > 0 ? '▲' : d < 0 ? '▼' : '='} ${d ? fmt(Math.abs(d)) : ''}</span></div>`;
        }).join('')}</div>
        <h4>Clasificación</h4>
        <div class="ranklist">${rk.map((x, i) => `<div class="${i === 0 ? 'first' : ''}"><span>${i + 1}. ${esc(x.name)}</span><b>${fmt(x.wealth)} €</b></div>`).join('')}</div>
        <button class="primary" id="ok">${G.phase === 'ended' ? 'Ver resultado final' : `Empezar ronda ${sm.round + 1}`}</button>
      </div>`, { center: true });
      setTimeout(() => animateTo(G.companies.map((c) => c.price)), 250);
      document.getElementById('ok').onclick = () => { closeSheet(); resolve(); };
    });
  }

  function showMenu() {
    openSheet(`<div class="card"><div class="kind">Menú</div><h3>Partida en pausa</h3>
      <div class="stack">
        <button class="primary" id="m-close">Volver a la partida</button>
        <button class="secondary" id="m-rules">Cómo se juega</button>
        <button class="secondary" id="m-log">Ver historial</button>
        <button class="secondary" id="m-theme">${cfg.theme === 'dark' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}</button>
        <button class="secondary danger" id="m-exit">Salir al menú (se guarda)</button>
      </div></div>`);
    document.getElementById('m-close').onclick = closeSheet;
    document.getElementById('m-rules').onclick = showHowTo;
    document.getElementById('m-theme').onclick = () => { cfg.theme = cfg.theme === 'dark' ? 'light' : 'dark'; storeCfg(); applyTheme(); closeSheet(); renderGame(); };
    document.getElementById('m-log').onclick = () => {
      openSheet(`<div class="card"><div class="kind">Historial</div><h3>Últimos movimientos</h3>
        <div class="loglist">${G.log.slice().reverse().map((l) => `<div>${esc(l)}</div>`).join('')}</div>
        <button class="primary" id="ok">Cerrar</button></div>`);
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
      <button class="primary whats" id="share">Compartir por WhatsApp</button>
      <button class="secondary" id="copy">Copiar resumen</button>
      <button class="primary" id="again">Jugar otra vez</button>
      <button class="secondary" id="stats2">🏆 Récords</button>
      <button class="secondary" id="home">Menú principal</button>
    </div>`;
    recordGame();
    document.getElementById('share').onclick = shareWhatsApp;
    document.getElementById('copy').onclick = copyShare;
    document.getElementById('stats2').onclick = showStats;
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
