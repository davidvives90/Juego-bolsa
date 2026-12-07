/* Interfaz del juego: configuración, tablero, compra/venta, cartas, turnos de bots y final. */
(function () {
  const E = window.BolsaEngine;
  const Bots = window.BolsaBots;
  const DEV_PARAM = (location.search.match(/[?&]dev=(\w+)/) || [])[1] || '';
  const SAVE_KEY = 'bolsa.partida.v4' + (DEV_PARAM ? '.' + DEV_PARAM : '');
  const myDevice = DEV_PARAM || localStorage.getItem('bolsa.device') || (() => {
    const d = Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
    localStorage.setItem('bolsa.device', d);
    return d;
  })();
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
  // Abreviado para tablas: 2.620 -> 2,62k · 1.821.318 -> 1,82M (como mucho 2 decimales). Por debajo de 10.000 se ve entero.
  const fmtK = (n, min = 10000) => {
    const v = Math.round(n || 0), a = Math.abs(v);
    if (a < min) return fmt(v);
    const [d, u] = a >= 1e9 ? [1e9, 'B'] : a >= 1e6 ? [1e6, 'M'] : [1e3, 'k'];
    return (v < 0 ? '-' : '') + String(Math.round((a / d) * 100) / 100).replace('.', ',') + u;
  };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const save = () => {
    if (ON && !ON.host) return;
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(G)); } catch (e) { /* sin espacio */ }
    pushState();
  };
  // Jugador que se maneja desde este móvil (en local, todos los humanos).
  const isMine = (p) => !p.isBot && (!G || !G.online || p.device === myDevice);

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
      if (!isMine(pl)) return;
      const ps = st.players[pl.name] || (st.players[pl.name] = { played: 0, won: 0, best: 0, sum: 0, podiums: 0 });
      ps.played += 1;
      if (pos === 0) ps.won += 1;
      if (pos < 3) ps.podiums += 1;
      ps.sum += r.wealth;
      ps.best = Math.max(ps.best, r.wealth);
      ps.last = date;
      if (cfg.achievements) {
        ps.ach = ps.ach || {};
        const fresh = ACH.filter((a) => !ps.ach[a.id] && a.test({ pl, r, pos, rk, ps }));
        fresh.forEach((a) => { ps.ach[a.id] = date; });
        if (fresh.length) (G.newAch = G.newAch || []).push({ name: pl.name, list: fresh.map((a) => a.id) });
      }
      if (!st.best || r.wealth > st.best.value) st.best = { name: pl.name, value: r.wealth, date };
    });
    // Liga entre amigos: puntos por puesto para los jugadores de verdad (los bots no puntúan). Una temporada por mes.
    const humans = rk.filter((r) => !G.players[r.id].isBot);
    if (humans.length && !G.tutorial) {
      const season = date.slice(0, 7);
      st.league = st.league || {};
      const L = st.league[season] || (st.league[season] = {});
      G.leaguePts = {};
      rk.forEach((r, pos) => {
        const pl = G.players[r.id];
        if (pl.isBot) return;
        const pts = LEAGUE_PTS[pos] || 1;
        const e = L[pl.name] || (L[pl.name] = { pts: 0, played: 0, won: 0, best: 0 });
        e.pts += pts; e.played += 1; if (pos === 0) e.won += 1; e.best = Math.max(e.best, r.wealth);
        G.leaguePts[pl.name] = pts;
      });
      const seasons = Object.keys(st.league).sort().slice(-12);
      st.league = Object.fromEntries(seasons.map((k) => [k, st.league[k]]));
    }
    st.total += 1;
    st.games.unshift({ date, rounds: G.round - 1, companies: G.companies.length, ranking: rk.map((r) => ({ name: r.name, wealth: r.wealth, bot: G.players[r.id].isBot })) });
    st.games = st.games.slice(0, 20);
    localStorage.setItem(STATS_KEY, JSON.stringify(st));
    G.statsSaved = true;
    setTimeout(() => { cloudSync().catch(() => {}); }, 1500);
    save();
  }
  const ACH = [
    { id: 'cienmil', ico: '💯', name: 'Cien mil', desc: 'Acaba una partida con 100.000 € o más', test: (x) => x.r.wealth >= 1e5 },
    { id: 'millon', ico: '💰', name: 'Millonario', desc: 'Acaba una partida con 1.000.000 € o más', test: (x) => x.r.wealth >= 1e6 },
    { id: 'techo', ico: '🌧️', name: 'Lluvia de millones', desc: 'Cobra 50.000 € o más de una vez por el techo', test: (x) => (x.pl.track || {}).maxPayout >= 50000 },
    { id: 'hierro', ico: '🗿', name: 'Mano de hierro', desc: 'Gana sin vender ni una acción', test: (x) => x.pos === 0 && x.rk.length > 1 && (x.pl.track || {}).sold === 0 },
    { id: 'remontada', ico: '🚀', name: 'Remontada', desc: 'Gana después de ir último en la segunda mitad', test: (x) => x.pos === 0 && (x.pl.track || {}).wasLast },
    { id: 'tiburon', ico: '🦈', name: 'Tiburón', desc: 'Gana con más del doble que el segundo', test: (x) => x.pos === 0 && x.rk[1] && x.r.wealth > 2 * x.rk[1].wealth },
    { id: 'superviviente', ico: '🩹', name: 'Superviviente', desc: 'Gana después de pagar en el suelo 3 veces o más', test: (x) => x.pos === 0 && (x.pl.track || {}).floorPaid >= 3 },
    { id: 'mision', ico: '🎯', name: 'Misión cumplida', desc: 'Cumple tu objetivo secreto', test: (x) => (G.goalResults || []).some((g) => g.pid === x.pl.id && g.done) },
    { id: 'martillo', ico: '🔨', name: 'Martillazo', desc: 'Gana una subasta', test: (x) => (x.pl.track || {}).auctions >= 1 },
    { id: 'francotirador', ico: '⚔️', name: 'Francotirador', desc: 'Juega una carta de ataque', test: (x) => (x.pl.track || {}).attacks >= 1 },
    { id: 'diversificado', ico: '🧺', name: 'Diversificado', desc: 'Acaba con acciones de todas las empresas', test: (x) => x.pl.shares.every((q) => q > 0) },
    { id: 'maraton', ico: '🏃', name: 'Maratón', desc: 'Termina una partida de 20 rondas o más', test: () => G.round - 1 >= 20 },
    { id: 'enred', ico: '🌐', name: 'En red', desc: 'Termina una partida online', test: () => !!G.online },
    { id: 'banquero', ico: '🏦', name: 'Banquero', desc: 'Pide un préstamo y acaba la partida sin deber nada', test: (x) => (x.pl.track || {}).loans >= 1 && !x.pl.debt },
    { id: 'reto', ico: '📅', name: 'Retador', desc: 'Juega un reto del día', test: () => !!G.daily },
    { id: 'veterano', ico: '🎖️', name: 'Veterano', desc: 'Juega 10 partidas', test: (x) => x.ps.played >= 10 },
  ];
  const LEAGUE_PTS = [10, 6, 4, 3, 2, 1];
  const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  const seasonName = (k) => `${MONTHS[+k.slice(5, 7) - 1]} ${k.slice(0, 4)}`;
  const leagueRows = (L) => Object.entries(L || {}).sort((a, b) => b[1].pts - a[1].pts || b[1].won - a[1].won || b[1].best - a[1].best);
  function leagueHtml(st) {
    const seasons = Object.keys(st.league || {}).sort();
    if (!seasons.length) return '';
    const cur = new Date().toISOString().slice(0, 7);
    const rows = leagueRows(st.league[cur]);
    const prev = seasons.filter((k) => k < cur).slice(-1)[0];
    const champ = prev ? leagueRows(st.league[prev])[0] : null;
    return `<h4>🏆 Liga de ${seasonName(cur)}</h4>
      ${rows.length ? `<table class="stats league"><tr><th></th><th></th><th>Puntos</th><th>Partidas</th><th>Ganadas</th></tr>
        ${rows.map(([n, e], i) => `<tr class="${i === 0 ? 'lead' : ''}"><td>${['🥇', '🥈', '🥉'][i] || i + 1 + 'º'}</td><td>${esc(n)}</td><td><b>${e.pts}</b></td><td>${e.played}</td><td>${e.won}</td></tr>`).join('')}</table>`
        : '<p class="hint">Aún no hay partidas este mes.</p>'}
      <p class="hint">Puntos por partida: 1º 10 · 2º 6 · 3º 4 · 4º 3 · 5º 2 · 6º 1. Solo puntúan las personas. Cada mes empieza una temporada nueva.</p>
      ${champ ? `<div class="bestbox">👑 Campeón de ${seasonName(prev)}: <b>${esc(champ[0])}</b> con ${champ[1].pts} puntos</div>` : ''}`;
  }
  const fmtDate = (iso) => new Date(iso).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });

  // ======================= NUBE (Google Play Games, preparado) =======================
  const Cloud = window.BolsaCloud || { available: () => false, player: () => null };
  // Mezcla lo del móvil con lo de la nube sin perder nada: de cada cosa se queda la versión con más partidas.
  function mergeStats(a, b) {
    if (!b) return a;
    const out = Object.assign({}, a);
    out.players = Object.assign({}, b.players || {}, a.players || {});
    for (const [n, pb] of Object.entries(b.players || {})) {
      const pa = (a.players || {})[n];
      if (pa && pb.played > pa.played) out.players[n] = { ...pb, ach: Object.assign({}, pb.ach || {}, pa.ach || {}) };
      else if (pa) out.players[n] = { ...pa, ach: Object.assign({}, pb.ach || {}, pa.ach || {}) };
    }
    out.best = [a.best, b.best].filter(Boolean).sort((x, y) => y.value - x.value)[0] || null;
    const seen = new Set();
    out.games = [...(a.games || []), ...(b.games || [])].filter((g) => !seen.has(g.date) && seen.add(g.date)).sort((x, y) => (x.date < y.date ? 1 : -1)).slice(0, 20);
    out.total = Math.max(a.total || 0, b.total || 0);
    out.league = Object.assign({}, b.league || {});
    for (const [k, L] of Object.entries(a.league || {})) {
      out.league[k] = Object.assign({}, out.league[k] || {});
      for (const [n, e] of Object.entries(L)) if (!out.league[k][n] || e.played >= out.league[k][n].played) out.league[k][n] = e;
    }
    return out;
  }
  async function cloudSync() {
    if (!Cloud.available() || !Cloud.player()) return;
    const remote = await Cloud.load();
    if (remote && remote.stats) {
      localStorage.setItem(STATS_KEY, JSON.stringify(mergeStats(getStats(), remote.stats)));
      const d = Object.assign({}, remote.daily || {}, getDaily());
      localStorage.setItem(DAILY_KEY, JSON.stringify(d));
    }
    await Cloud.save({ v: 1, stats: getStats(), daily: getDaily() });
  }
  function cloudHtml() {
    const pl = Cloud.player();
    if (!Cloud.available()) return `<div class="cloudbox">☁️ <b>Google Play Games</b><br><small>Pronto podrás iniciar sesión con tu cuenta de Google Play Games para guardar en la nube tus récords, tu liga y tus logros, y no perderlos al cambiar de móvil. Llegará con la versión de Google Play.</small></div>`;
    return `<div class="cloudbox">☁️ <b>Google Play Games</b><br>${pl ? `<small>Conectado como <b>${esc(pl.name)}</b>. Tus récords, liga y logros se guardan en la nube.</small><button class="secondary" id="csync">Sincronizar ahora</button>`
      : '<small>Inicia sesión para guardar en la nube tus récords, liga y logros.</small><button class="primary" id="clogin">Iniciar sesión con Google Play Games</button>'}</div>`;
  }
  function bindCloud() {
    const li = document.getElementById('clogin');
    if (li) li.onclick = async () => { const r = await Cloud.signIn(false); if (r.ok) { await cloudSync(); toast('Conectado y sincronizado'); showStats(); } else toast('No se ha podido iniciar sesión'); };
    const sy = document.getElementById('csync');
    if (sy) sy.onclick = async () => { await cloudSync(); toast('Sincronizado'); showStats(); };
  }

  function showStats() {
    const st = getStats();
    const names = Object.keys(st.players).sort((a, b) => st.players[b].won - st.players[a].won || st.players[b].played - st.players[a].played);
    openSheet(`<div class="card"><div class="kind">Guardado en este móvil</div><h3>Récords</h3>
      ${st.best ? `<div class="bestbox">🏆 Mayor fortuna: <b>${fmt(st.best.value)} €</b><br>${esc(st.best.name)} · ${fmtDate(st.best.date)}</div>` : '<p>Aún no hay partidas terminadas.</p>'}
      ${cloudHtml()}
      ${leagueHtml(st)}
      ${names.length ? `<h4>Jugadores</h4><table class="stats"><tr><th></th><th>Partidas</th><th>Ganadas</th><th>Mejor</th><th>Media</th></tr>
        ${names.map((n) => { const p = st.players[n]; return `<tr><td>${esc(n)}</td><td>${p.played}</td><td>${p.won} <small>(${Math.round((p.won / p.played) * 100)} %)</small></td><td>${fmt(p.best)}</td><td>${fmt(Math.round(p.sum / p.played / 100) * 100)}</td></tr>`; }).join('')}</table>` : ''}
      ${names.some((n) => st.players[n].ach) ? `<h4>Logros</h4><div class="achlist">${names.map((n) => {
        const got = st.players[n].ach || {};
        return `<div><b>${esc(n)}</b> <span>${Object.keys(got).length}/${ACH.length}</span><div class="achicons">${ACH.map((a) => `<span class="${got[a.id] ? 'on' : ''}" title="${esc(a.name)}">${a.ico}</span>`).join('')}</div></div>`;
      }).join('')}</div>
      <details class="achhelp"><summary>Ver todos los logros</summary>${ACH.map((a) => `<div>${a.ico} <b>${esc(a.name)}</b>: ${esc(a.desc)}</div>`).join('')}</details>` : ''}
      ${st.games.length ? `<h4>Últimas partidas</h4><div class="ranklist">${st.games.slice(0, 8).map((g) => `<div><span>${fmtDate(g.date)} · ${g.rounds} rondas</span><b>🏆 ${esc(g.ranking[0].name)}</b></div>`).join('')}</div>` : ''}
      <div class="stack" style="margin-top:12px">
        <button class="primary" id="ok">Cerrar</button>
        ${st.total ? '<button class="secondary danger" id="wipe">Borrar estadísticas</button>' : ''}
      </div></div>`, { center: true });
    document.getElementById('ok').onclick = closeSheet;
    bindCloud();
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
      G.daily ? `📅 *La Bolsa · Reto del día ${fmtDate(G.daily + 'T12:00:00')}*` : `📈 *La Bolsa* · partida de ${G.round - 1} rondas con ${G.companies.length} empresas`,
      '',
      ...rk.map((r, i) => `${medals[i] || `${i + 1}.`} ${r.name}${G.players[r.id].isBot ? ' 🤖' : ''}: ${fmt(r.wealth)} €`),
      '',
      'Cotizaciones finales: ' + G.companies.map((c) => `${c.short} ${fmt(c.price)}`).join(' · '),
      '',
      G.daily ? '¿Lo superas? Hoy todos juegan las mismas cartas 🎯' : `¿Quién se atreve con la revancha? 🎲`,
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

  // ======================= SONIDOS, VIBRACIÓN Y BILLETES =======================
  let audioCtx = null;
  function tone(freq, start, dur, type = 'sine', vol = 0.15, slideTo) {
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      const t0 = audioCtx.currentTime + start;
      const o = audioCtx.createOscillator(); const g = audioCtx.createGain();
      o.type = type; o.frequency.setValueAtTime(freq, t0);
      if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
      g.gain.setValueAtTime(vol, t0); g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
      o.connect(g); g.connect(audioCtx.destination); o.start(t0); o.stop(t0 + dur + 0.05);
    } catch (e) { /* sin audio */ }
  }
  const FX = {
    coin() { if (!cfg.fx) return; tone(988, 0, 0.12, 'square', 0.08); tone(1319, 0.1, 0.35, 'square', 0.08); },
    crash() { if (!cfg.fx) return; tone(420, 0, 0.6, 'sawtooth', 0.12, 60); FX.vib([120, 60, 200]); },
    vib(p) { if (cfg.fx && navigator.vibrate) try { navigator.vibrate(p); } catch (e) { /* nada */ } },
    rain(n = 28) {
      if (!cfg.fx) return;
      const box = document.createElement('div'); box.className = 'rain';
      for (let i = 0; i < n; i++) {
        const b = document.createElement('span');
        b.textContent = ['💶', '💵', '💰', '🪙'][i % 4];
        b.style.left = Math.random() * 100 + '%';
        b.style.animationDelay = Math.random() * 0.9 + 's';
        b.style.fontSize = 18 + Math.random() * 18 + 'px';
        box.appendChild(b);
      }
      document.body.appendChild(box);
      setTimeout(() => box.remove(), 3200);
      FX.vib(40);
    },
  };
  // Efectos según el dinero que se mueve.
  function fxFor(events) {
    if (!cfg.fx || !events) return;
    const { rows } = moneyRows(events);
    const pos = rows.filter((r) => r.total > 0).reduce((s, r) => s + r.total, 0);
    const neg = rows.some((r) => r.total < 0);
    if (neg) FX.crash();
    else if (pos) FX.coin();
    if (pos >= 10000) FX.rain();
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
    theme: 'light', pace: 'normal', numCompanies: 6, bankruptcy: false,
    attacks: true, auctions: true, chains: true, doubleFinal: true, goals: true, fx: true, achievements: true,
    gameMode: 'classic', maxHoldings: 0, sectors: true, loans: true,
  });
  let cfg = (() => { try { return Object.assign(defaultCfg(), JSON.parse(localStorage.getItem(CFG_KEY))); } catch (e) { return defaultCfg(); } })();
  if (cfg.mode === 'cards') cfg.mode = 'rounds';
  const applyTheme = () => {
    document.documentElement.dataset.theme = cfg.theme;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = cfg.theme === 'dark' ? '#10231c' : '#f3efe6';
  };
  applyTheme();
  const PACE_MS = { turbo: 900, fast: 2000, normal: 5000, tap: 0 };
  let step = 1; // cantidad por pulsación: 1, 5, 10 o 'all'
  const botNames = ['Bot Lola', 'Bot Paco', 'Bot Rita', 'Bot Max', 'Bot Sara', 'Bot Teo'];
  // Modos de juego: Clásico y Broker fijan las reglas; Personalizado deja elegirlas todas.
  const PREFS = ['fx', 'achievements']; // preferencias de este móvil, no reglas
  const RULE_KEYS = ['floorPay', 'roundCards', 'bankruptcy', 'startCash', 'attacks', 'auctions', 'chains', 'doubleFinal', 'goals', 'sectors', 'loans'];
  const BASE_RULES = { floorPay: 200, roundCards: true, bankruptcy: false, startCash: 3000 };
  const GAME_MODES = [
    { id: 'classic', ico: '🎲', name: 'Clásico', desc: 'Las reglas del tablero: comprar, vender, cartas de turno y carta de mercado al final de cada ronda. Sin extras.',
      rules: { ...BASE_RULES, attacks: false, auctions: false, chains: false, doubleFinal: false, goals: false, sectors: false, loans: false } },
    { id: 'broker', ico: '💼', name: 'Broker', desc: 'El clásico con todo: ataques entre jugadores, subastas, burbujas y rumores, objetivos secretos y ronda final doble.',
      rules: { ...BASE_RULES, attacks: true, auctions: true, chains: true, doubleFinal: true, goals: true, sectors: false, loans: false } },
    { id: 'advanced', ico: '🏦', name: 'Avanzado', desc: 'El Broker más sectores (banca, energía…) con noticias que mueven sectores enteros y en cadena, y préstamos del banco.',
      rules: { ...BASE_RULES, attacks: true, auctions: true, chains: true, doubleFinal: true, goals: true, sectors: true, loans: true } },
    { id: 'custom', ico: '⚙️', name: 'Personalizado', desc: 'Tú eliges cada regla (suelo, bancarrota, dinero inicial…) y cada extra.', rules: null },
  ];
  // Configuración que vale para la partida según el modo elegido.
  const gameCfg = (base = cfg) => {
    const m = GAME_MODES.find((x) => x.id === base.gameMode) || GAME_MODES[0];
    const out = m.rules ? Object.assign({}, base, m.rules) : Object.assign({}, base);
    out.numCompanies = Math.min(10, out.numCompanies);
    return out;
  };
  const modeName = () => (GAME_MODES.find((x) => x.id === cfg.gameMode) || GAME_MODES[0]).name;
  const EXTRAS = [
    ['attacks', '⚔️ Ataques entre jugadores', 'Cartas para mandar a Hacienda a otro, demandarle o lanzarle una OPA hostil.'],
    ['auctions', '🔨 Subastas', 'Cada 2 rondas se subasta un paquete de acciones a sobre cerrado.'],
    ['chains', '🫧 Eventos en cadena', 'Burbujas que suben varias rondas y estallan, y rumores que se cumplen la ronda siguiente.'],
    ['doubleFinal', '🔥 Ronda final doble', 'En la última ronda las subidas, bajadas y dividendos valen el doble.'],
    ['goals', '🎯 Objetivos secretos', 'Cada jugador tiene uno; si lo cumple, cobra un 20 % más al final.'],
    ['sectors', '📰 Sectores y noticias', 'El tablero se agrupa por sectores (banca, energía…) y salen noticias que mueven un sector entero, a veces en cadena.'],
    ['loans', '🏦 Préstamos del banco', 'Pide dinero al banco en tu turno y devuélvelo cuando quieras. Se paga un 10 % de interés por ronda.'],
    ['fx', '🔊 Sonidos y vibración', 'Monedas, lluvia de billetes en los cobros grandes y vibración en los golpes.'],
    ['achievements', '🏅 Logros', 'Se desbloquean y se guardan en los récords de este móvil.'],
  ];

  function greeting() {
    const me = cfg.players.find((p) => p.type === 'human');
    if (!me || !me.name) return '';
    const ps = getStats().players[me.name.trim()];
    if (!ps) return `<p class="hello">Hola, ${esc(me.name)} 👋</p>`;
    return `<p class="hello">Hola, ${esc(me.name)} 👋 · ${ps.won} de ${ps.played} partidas ganadas</p>`;
  }

  // ======================= PARTIDA GUIADA =======================
  // Partida corta contra un bot fácil con consejos paso a paso que se cierran con «Entendido».
  const TUT = {
    board: { at: '.board', pos: 'bottom', t: '👋 <b>Bienvenido a La Bolsa.</b> Esto es el tablero: cada columna es una empresa y la bolita marca el precio de su acción, de 100 a 2.500. Todas empiezan en 1.000.' },
    table: { at: '.matrix', pos: 'bottom', t: '👥 Aquí ves las acciones y el dinero de cada jugador. Tu fila está marcada en amarillo. «Total» es lo que vale todo lo tuyo: <b>gana quien más Total tenga al final</b>.' },
    buy: { at: '.panel-area .row', pos: 'top', t: '🛒 <b>Paso 1: comprar o vender.</b> Pulsa <b>+</b> para comprar y <b>−</b> para vender, al precio del tablero. Arriba eliges cuántas de golpe. Prueba a comprar unas cuantas.' },
    flip: { at: '#endturn', pos: 'top', t: '🂠 <b>Paso 2: girar carta.</b> Cuando acabes de comprar, gira la carta. Moverá los precios de algunas empresas.' },
    choose: { at: '.panel-area .card', pos: 'top', t: '👆 <b>Paso 3: elegir.</b> Esta carta te deja decidir: toca la empresa que quieres que suba (o la que quieres que baje). Consejo: haz subir las que tienes.' },
    result: { at: '.board', pos: 'bottom', t: '📈 La carta ya se ha aplicado y el tablero se ha movido. Si una acción pasa de 2.500, <b>cobras el exceso</b> por cada acción. Si baja de 100, eliges <b>pagar</b> o <b>entregar</b> esas acciones.' },
    bot: { at: '.panel-area', pos: 'top', t: '🤖 Ahora juega el bot: compra, gira su carta y elige. Tú solo mira cómo se mueve el tablero.' },
    roundend: { at: null, pos: 'top', t: '🏁 <b>Fin de ronda:</b> sale una carta de mercado que afecta a todos (dividendos, Hacienda…) y la clasificación. Esta partida dura 3 rondas.' },
    end: { at: null, pos: 'top', t: '🎉 <b>¡Ya sabes jugar!</b> Prueba el modo Broker para ataques y subastas, o el Avanzado con 25 empresas, sectores y préstamos.' },
  };
  function startTutorial() {
    const me = cfg.players.find((x) => x.type === 'human');
    startGame({ players: [{ name: (me && me.name) || 'Jugador 1', type: 'human' }, { name: 'Bot Lola', type: 'facil' }],
      gameMode: 'classic', mode: 'rounds', roundLimit: 3, numCompanies: 4, maxHoldings: 0, tutorial: true });
  }
  let tutShown = null;
  function tutTip(key) {
    if (!G || !G.tutorial) return;
    G.tutSeen = G.tutSeen || [];
    if (G.tutSeen.includes(key) || tutShown) return;
    const tip = TUT[key];
    if (!tip) return;
    tutShown = key;
    let el = document.getElementById('tut');
    if (!el) { el = document.createElement('div'); el.id = 'tut'; document.body.appendChild(el); }
    const n = Object.keys(TUT).indexOf(key) + 1;
    el.className = 'show ' + tip.pos;
    el.innerHTML = `<div class="tt">${tip.t}</div><div class="tb"><span>${n}/${Object.keys(TUT).length}</span><button class="primary" id="tutok">Entendido</button></div>`;
    document.querySelectorAll('.tut-hl').forEach((x) => x.classList.remove('tut-hl'));
    const target = tip.at && document.querySelector(tip.at);
    if (target) target.classList.add('tut-hl');
    document.getElementById('tutok').onclick = () => {
      G.tutSeen.push(key); tutShown = null; el.className = '';
      document.querySelectorAll('.tut-hl').forEach((x) => x.classList.remove('tut-hl'));
      save();
      tutNext();
    };
  }
  // Decide qué consejo toca según el momento de la partida.
  function tutNext() {
    if (!G || !G.tutorial || tutShown) return;
    const p = G.players[G.current];
    if (G.phase === 'ended') return tutTip('end');
    if (document.querySelector('.roundend')) return tutTip('roundend');
    if (G.phase === 'trade' && isMine(p) && document.getElementById('endturn')) {
      for (const k of ['board', 'table', 'buy', 'flip']) if (!(G.tutSeen || []).includes(k)) return tutTip(k);
    }
    if (G.phase === 'card' && isMine(p) && document.getElementById('apply')) return tutTip('choose');
    if (G.phase === 'played' && isMine(p)) return tutTip('result');
    if (p.isBot && (G.tutSeen || []).includes('flip')) return tutTip('bot');
  }
  // Re-colocar el resaltado tras cada repintado
  function tutAfterRender() {
    if (!G || !G.tutorial) return;
    if (tutShown) {
      const tip = TUT[tutShown];
      const target = tip.at && document.querySelector(tip.at);
      if (target && !target.classList.contains('tut-hl')) target.classList.add('tut-hl');
    } else setTimeout(tutNext, 350);
  }

  // ======================= RETO DIARIO =======================
  // Misma semilla para todos el mismo día: mismas cartas y mismas noticias. Cuenta el primer intento.
  const DAILY_KEY = 'bolsa.reto.v1';
  const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const dailySeed = (day) => { let h = 2166136261; for (const ch of 'bolsa-' + day) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
  function getDaily() { try { return JSON.parse(localStorage.getItem(DAILY_KEY)) || {}; } catch (e) { return {}; } }
  function dailyButton() {
    const d = getDaily()[todayStr()];
    return `<button class="secondary daily" id="daily">📅 Reto del día${d ? ` · tu marca: ${fmt(d.wealth)} € (${d.pos}º)` : ': todos juegan las mismas cartas hoy'}</button>`;
  }
  function startDaily() {
    const me = cfg.players.find((x) => x.type === 'human');
    const day = todayStr();
    startGame({
      players: [{ name: (me && me.name) || 'Jugador 1', type: 'human' }, { name: 'Bot Lola', type: 'normal' }, { name: 'Bot Paco', type: 'normal' }, { name: 'Bot Max', type: 'dificil' }],
      gameMode: 'custom', mode: 'rounds', roundLimit: 8, numCompanies: 8, floorPay: 200, roundCards: true, startCash: 3000, bankruptcy: false, maxHoldings: 0,
      attacks: false, auctions: false, chains: true, doubleFinal: true, goals: false, sectors: true, loans: true,
      seed: dailySeed(day), daily: day,
    });
  }
  function recordDaily() {
    if (!G || !G.daily || G.dailySaved) return;
    const all = getDaily();
    const rk = E.ranking(G);
    const pos = rk.findIndex((r) => !G.players[r.id].isBot);
    if (!all[G.daily] && pos >= 0) all[G.daily] = { wealth: rk[pos].wealth, pos: pos + 1 };
    // solo los últimos 60 días
    const keys = Object.keys(all).sort().slice(-60);
    localStorage.setItem(DAILY_KEY, JSON.stringify(Object.fromEntries(keys.map((k) => [k, all[k]]))));
    G.dailySaved = true;
  }

  function renderSetup() {
    stopTimer();
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(SAVE_KEY)); } catch (e) { saved = null; }
    const canResume = saved && saved.phase !== 'ended' && saved.version === 4;
    let lastRoom = null;
    try { lastRoom = JSON.parse(localStorage.getItem(ROOM_KEY)); } catch (e) { lastRoom = null; }
    const gcNow = gameCfg();
    const seg = (name, opts, val) => `<div class="seg" data-seg="${name}">${opts.map(([v, l]) => `<button data-v="${v}" class="${String(v) === String(val) ? 'on' : ''}">${l}</button>`).join('')}</div>`;
    app.innerHTML = `
      <div class="setup">
        <h1 class="brand"><img src="img/logo.png" alt="La Bolsa"></h1>
        <p class="tagline">Compra, vende y aguanta el lunes negro.</p>
        ${greeting()}
        ${getStats().total ? '' : '<button class="primary tutbtn" id="tutorial">🎓 Primera partida guiada: aprende jugando</button>'}
        <button class="primary quick" id="quick">⚡ Partida rápida: tú contra 2 bots, 5 rondas</button>
        ${dailyButton()}
        ${canResume ? `<button class="primary" id="resume">Continuar partida${saved.online ? ' online' : ''} (ronda ${saved.round})</button><div style="height:14px"></div>` : ''}
        ${!canResume && lastRoom && !lastRoom.host ? `<button class="primary" id="rejoin">Volver a la sala ${esc(lastRoom.code)}</button><div style="height:14px"></div>` : ''}
        <div class="panel">
          <h2>Modo de juego</h2>
          <div class="modes">${GAME_MODES.map((m) => `<button class="modecard ${cfg.gameMode === m.id ? 'on' : ''}" data-gm="${m.id}">
            <span class="mi">${m.ico}</span><span><b>${m.name}</b><small>${m.desc}</small></span></button>`).join('')}</div>
        </div>
        <div class="panel">
          <h2>Jugadores</h2>
          <div id="plist">${cfg.players.map((p, i) => `
            <div class="prow">
              <input data-i="${i}" class="pname" value="${esc(p.name)}" maxlength="14">
              <select data-i="${i}" class="ptype">
                <option value="human" ${p.type === 'human' ? 'selected' : ''}>Humano</option>
                <option value="facil" ${p.type === 'facil' ? 'selected' : ''}>Bot fácil</option>
                <option value="normal" ${p.type === 'normal' ? 'selected' : ''}>Bot normal</option>
                <option value="dificil" ${p.type === 'dificil' ? 'selected' : ''}>Bot difícil</option>
              </select>
              <button class="icon-btn pdel" data-i="${i}" ${cfg.players.length <= 2 ? 'disabled' : ''} aria-label="Quitar">✕</button>
            </div>`).join('')}</div>
          ${cfg.players.length < 6 ? '<button class="ghost" id="padd">+ Añadir jugador</button>' : ''}
        </div>
        <div class="panel">
          <h2>Empresas en el tablero</h2>
          ${seg('numCompanies', [[4, '4'], [5, '5'], [6, '6'], [7, '7'], [8, '8'], [9, '9'], [10, '10']], gcNow.numCompanies)}
          <div class="legend">${E.Cards.COMPANIES.slice(0, gcNow.numCompanies).map((c) => `<span><i style="background:${c.color}"></i>${esc(c.name)}</span>`).join('')}</div>
          <div class="manual"><label for="maxHold">¿De cuántas empresas distintas puede tener acciones cada jugador?</label>
            <select id="maxHold">${[0, ...Array.from({ length: gcNow.numCompanies }, (_, i) => i + 1)].map((v) => `<option value="${v}" ${(cfg.maxHoldings || 0) === v ? 'selected' : ''}>${v ? v : 'Sin límite'}</option>`).join('')}</select></div>
        </div>
        <div class="panel">
          <h2>Duración</h2>
          ${seg('mode', [['rounds', 'Por rondas'], ['time', 'Por tiempo']], cfg.mode)}
          ${cfg.mode === 'rounds'
            ? seg('roundLimit', [[5, '5'], [10, '10'], [15, '15'], [20, '20']], cfg.roundLimit)
            : seg('timeLimitMin', [[15, '15 min'], [30, '30 min'], [60, '1 hora']], cfg.timeLimitMin)}
          <div class="manual"><label for="manualIn">${cfg.mode === 'rounds' ? 'O escribe las rondas' : 'O escribe los minutos'}</label>
            <input id="manualIn" type="number" inputmode="numeric" min="1" max="${cfg.mode === 'rounds' ? 200 : 600}" value="${cfg.mode === 'rounds' ? cfg.roundLimit : cfg.timeLimitMin}"></div>
          <div class="rules">${cfg.mode === 'rounds' ? 'Una ronda = todos los jugadores juegan su turno y sale la carta de fin de ronda.' : 'Al acabarse el tiempo se termina la ronda en curso y acaba la partida.'}</div>
        </div>
        ${cfg.gameMode === 'custom' ? `<div class="panel">
          <h2>Reglas</h2>
          <div class="field"><label>Si una acción cae por debajo de 100, se paga por acción</label></div>
          ${seg('floorPay', [[200, '200 ★'], [500, '500'], [1000, '1.000'], ['drop', 'Lo que baje']], cfg.floorPay)}
          <div class="rules">★ recomendado. «Lo que baje»: si está en 100 y baja 1.000, se pagan 1.000 por acción. Cada dueño elige: pagar y quedarse las acciones, o entregarlas sin pagar nada.</div>
          <div class="field"><label>Carta de mercado al final de cada ronda</label></div>
          ${seg('roundCards', [[1, 'Sí'], [0, 'No']], cfg.roundCards ? 1 : 0)}
          <div class="field"><label>¿Se puede quedar alguien en bancarrota?</label></div>
          ${seg('bankruptcy', [[0, 'No ★'], [1, 'Sí']], cfg.bankruptcy ? 1 : 0)}
          <div class="rules">${cfg.bankruptcy ? 'Si alguien lo pierde todo, sigue jugando sin dinero ni acciones.' : 'Nadie se arruina: si la fortuna de un jugador baja de 1.000 €, el banco le da lo que le falte para seguir jugando.'}</div>
          <div class="field"><label>Dinero inicial</label></div>
          ${seg('startCash', [[3000, '3.000'], [5000, '5.000'], [10000, '10.000']], cfg.startCash)}
        </div>
        <div class="panel">
          <h2>Extras</h2>
          ${EXTRAS.filter((x) => !PREFS.includes(x[0])).map(([k, t, d]) => `<div class="xrow"><div><b>${t}</b><small>${d}</small></div>${seg(k, [[1, 'Sí'], [0, 'No']], cfg[k] ? 1 : 0)}</div>`).join('')}
        </div>` : ''}
        <div class="panel">
          <h2>Aspecto y ritmo</h2>
          ${seg('theme', [['light', 'Modo claro'], ['dark', 'Modo oscuro']], cfg.theme)}
          <div class="field"><label>Cartas de los bots</label></div>
          ${seg('pace', [['turbo', 'Súper rápido'], ['fast', 'Rápido'], ['normal', 'Normal'], ['tap', 'Tocar']], cfg.pace)}

          ${EXTRAS.filter((x) => PREFS.includes(x[0])).map(([k, t, d]) => `<div class="xrow"><div><b>${t}</b><small>${d}</small></div>${seg(k, [[1, 'Sí'], [0, 'No']], cfg[k] ? 1 : 0)}</div>`).join('')}
        </div>
        <button class="primary" id="start">Empezar partida en este móvil</button>
        <button class="primary online" id="online">🌐 Jugar online (cada uno en su móvil)</button>
        <button class="secondary" id="howto">Cómo se juega</button>
        ${getStats().total ? '<button class="secondary" id="tutorial2">🎓 Partida guiada</button>' : ''}
        <button class="secondary" id="stats">🏆 Liga, récords y estadísticas</button>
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
      cfg[key] = ['mode', 'theme', 'pace'].includes(key) ? v : key === 'roundCards' || key === 'bankruptcy' || EXTRAS.some((x) => x[0] === key) ? v === '1' : key === 'floorPay' && v === 'drop' ? 'drop' : +v;
      if (cfg.maxHoldings > cfg.numCompanies) cfg.maxHoldings = 0;
      storeCfg(); applyTheme(); renderSetup();
    })));
    app.querySelectorAll('[data-gm]').forEach((b) => (b.onclick = () => { cfg.gameMode = b.dataset.gm; storeCfg(); renderSetup(); }));
    document.getElementById('maxHold').onchange = (e) => { cfg.maxHoldings = +e.target.value; storeCfg(); };
    const mi = document.getElementById('manualIn');
    mi.addEventListener('change', () => {
      const max = cfg.mode === 'rounds' ? 200 : 600;
      const v = Math.max(1, Math.min(max, Math.round(+mi.value) || 0));
      if (!v) return;
      if (cfg.mode === 'rounds') cfg.roundLimit = v; else cfg.timeLimitMin = v;
      storeCfg(); renderSetup();
    });
    document.getElementById('start').onclick = startGame;
    const dl = document.getElementById('daily');
    if (dl) dl.onclick = startDaily;
    document.getElementById('quick').onclick = () => {
      const me = cfg.players.find((x) => x.type === 'human');
      startGame({ players: [{ name: (me && me.name) || 'Jugador 1', type: 'human' }, { name: 'Bot Lola', type: 'normal' }, { name: 'Bot Max', type: 'dificil' }], mode: 'rounds', roundLimit: 5, numCompanies: 5 });
    };
    document.getElementById('howto').onclick = showHowTo;
    const tb = document.getElementById('tutorial');
    if (tb) tb.onclick = startTutorial;
    const tb2 = document.getElementById('tutorial2');
    if (tb2) tb2.onclick = startTutorial;
    document.getElementById('stats').onclick = showStats;
    const resume = document.getElementById('resume');
    if (resume) resume.onclick = () => {
      G = saved;
      if (G.online) { const me = G.players.find((x) => x.device === myDevice); openRoom(G.online, true, me ? me.name : 'Anfitrión'); ON.inGame = true; }
      runGame();
    };
    document.getElementById('online').onclick = showOnline;
    const rejoin = document.getElementById('rejoin');
    if (rejoin) rejoin.onclick = () => { openRoom(lastRoom.code, false, lastRoom.name); renderLobby(); };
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
        <li><b>Suelo:</b> si una acción tiene que bajar de 100, se queda en 100 y cada dueño elige: <b>pagar</b> por acción lo que se haya elegido (200 recomendado, 500, 1.000 o lo que baje) y quedarse las acciones, o <b>entregar</b> sus acciones de esa empresa sin pagar nada. Nunca las dos cosas. Si paga y no le llega el efectivo, se venden otras acciones suyas, las más baratas primero.</li>
        <li><b>Techo:</b> lo que una acción suba por encima de 2.500 lo cobras por cada acción que tengas.</li>
        <li><b>Modo Avanzado:</b> las empresas se agrupan por sectores. Las <b>noticias de sector</b> mueven un sector entero al final de la ronda, y a veces avisan de otro efecto <b>en cadena</b> para la ronda siguiente. El <b>banco</b> te presta dinero en tu turno (como mucho lo que vale tu fortuna) y cobra un 10 % de interés cada ronda.</li>
        <li>Gana quien tenga más dinero sumando el valor de sus acciones (y restando lo que debas al banco).</li>
      </ul><button class="primary" id="ok">Entendido</button></div>`, { center: true });
    document.getElementById('ok').onclick = closeSheet;
  }

  function startGame(over) {
    if (over && over.target) over = null; // llamado desde un botón
    const C = gameCfg(Object.assign({}, cfg, over || {}));
    if (ON) {
      if (ON.host) { leaveRoom(); }
      else { leaveRoom(); renderSetup(); return; }
    }
    const players = C.players.map((p, i) => ({
      name: (p.name || '').trim() || `Jugador ${i + 1}`,
      isBot: p.type !== 'human',
      level: p.type === 'human' ? undefined : p.type,
    }));
    G = E.createGame({
      mode: C.mode, roundLimit: C.roundLimit, timeLimitMin: C.timeLimitMin,
      floorPay: C.floorPay, roundCards: C.roundCards, startCash: C.startCash, numCompanies: C.numCompanies,
      bankruptcy: !!C.bankruptcy, rescueCash: 1000, maxHoldings: +C.maxHoldings || 0,
      attacks: !!C.attacks, auctions: !!C.auctions, chains: !!C.chains, doubleFinal: !!C.doubleFinal, goals: !!C.goals,
      sectors: !!C.sectors, loans: !!C.loans, drawStarter: !C.tutorial,
    }, players, C.seed);
    if (C.daily) G.daily = C.daily;
    if (C.tutorial) { G.tutorial = true; G.tutSeen = []; tutShown = null; }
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
  function humansCount() { return G.players.filter(isMine).length; }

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
          await sleep(cfg.pace === 'turbo' ? 150 : 500);
          Bots.playTrades(G);
          display = G.companies.map((c) => c.price);
          setPanel(() => `<div class="turnbox">${steps(2)}<div class="bigturn">🤖 ${esc(p.name)}</div>
            <div class="ops">${esc(opsText(G.turnOps))}</div><p class="hint">Girando carta…</p></div>`);
          await sleep(PACE_MS[cfg.pace] ? Math.min(1500, PACE_MS[cfg.pace] / 2) : 1200);
        } else if (!isMine(p)) {
          await remoteWait(p, 'trade');
          display = G.companies.map((c) => c.price);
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
          else if (!isMine(p)) picks = await remoteWait(p, 'picks');
          else picks = await askPicks(p, desc);
        }
        E.playCard(G, picks);
        save();
        if ((G.floorPending || []).length) await settleFloor(G.lastPlay.events);
      }
      // 3) Resultado de la carta y paso al siguiente jugador
      if (G.phase === 'played') {
        const remote = !p.isBot && !isMine(p);
        const pace = p.isBot ? (PACE_MS[cfg.pace] || (G.online ? 5000 : 0)) : remote ? 8000 : 0;
        const money = moneyRows(G.lastPlay.events).rows.length > 0;
        // Con cobros o pagos se espera un poco más para leer la ventana, pero nunca más de 4 segundos
        const pace2 = pace && money ? Math.min(4000, Math.max(pace, cfg.pace === 'turbo' ? 2000 : 4000)) : pace;
        setPanel(resultPanel(p, pace2), () => { document.getElementById('next').onclick = () => release(); });
        setTimeout(() => animateTo(G.companies.map((c) => c.price)), 200);
        const popAt = G.cardsDrawn;
        if (money) setTimeout(() => { if (G && G.phase === 'played' && G.cardsDrawn === popAt) moneyPop(G.lastPlay.events, 'p' + popAt, moneyTitle(G.lastPlay.events)); }, 700);
        const w = waitFor();
        if (pace2) autoRelease(pace2);
        if (remote) ON.pendingAct = { pid: p.id, kind: 'next', res: () => release(), since: Date.now() };
        await w;
        hideMoneyPop();
        if (ON) ON.pendingAct = null;
        display = G.companies.map((c) => c.price);
        const r = E.endTurn(G);
        save();
        if ((G.floorPending || []).length) await settleFloor(r.roundEvents);
        if (r.roundEnd) {
          setPanel(() => '');
          if (ON && ON.host) { ON.ui = { roundEnd: { seq: G.round, r } }; pushState(); }
          await showRoundEnd(r);
          if (G.settings.auctions && G.phase !== 'ended' && r.roundSummary.round % 2 === 0) await runAuction();
        }
        display = G.companies.map((c) => c.price);
      }
    }
    save();
    if (ON && ON.host) pushState();
    renderFinal();
  }

  // ======================= SUELO: PAGAR O ENTREGAR =======================
  // Cada dueño de una acción que cae por debajo de 100 elige qué hace. events: lista donde añadir el resultado.
  async function settleFloor(events) {
    while ((G.floorPending || []).length) {
      const item = G.floorPending[0];
      const p = G.players[item.pid];
      G.floorAsk = { pid: p.id, key: `${G.cardsDrawn}-${G.round}-${p.id}-${item.ci}` };
      save();
      let ans;
      if (p.isBot) ans = { choice: E.autoFloorChoice(G, item) };
      else if (!isMine(p)) ans = (await remoteWait(p, 'floor')) || { choice: E.autoFloorChoice(G, G.floorPending[0]) };
      else ans = await askFloor(p, item);
      if (typeof ans === 'string') ans = { choice: ans };
      events.push(...E.resolveFloor(G, 0, ans.choice, ans.plan));
      G.floorAsk = null;
      save();
    }
  }
  // Devuelve {choice: 'pay'|'surrender', plan: {ci: cantidad a vender}}.
  function askFloor(p, item) {
    const c = G.companies[item.ci];
    const canPay = E.canPayFloor(G, item);
    const plan = {};
    const others = G.companies.map((co, ci) => ci).filter((ci) => ci !== item.ci && p.shares[ci] > 0);
    const raised = () => others.reduce((sum, ci) => sum + (plan[ci] || 0) * G.companies[ci].price, 0);
    return new Promise((resolve) => {
      let redraw = false;
      const draw = () => {
        const got = raised();
        const have = p.cash + got;
        const ok = canPay && have >= item.debt;
        const miss = Math.max(0, item.debt - have);
        openSheet(`<div class="card floorask ${redraw ? 'noanim' : ''}"><div class="kind">📉 ${c.short} toca suelo</div><h3>${esc(p.name)}, ¿qué haces con ${item.q === 1 ? 'tu acción' : `tus ${item.q} acciones`} de ${c.short}?</h3>
          <p class="hint">${esc(c.name)} ha caído por debajo de 100. Hay que pagar <b>${fmt(item.perShare)} € por acción (${fmt(item.debt)} €)</b> o entregarlas. Tu dinero: <b>${fmt(p.cash)} €</b>.</p>
          ${canPay && others.length ? `<h4>${p.cash >= item.debt ? 'Si quieres, vende acciones para pagar' : 'Elige qué acciones vendes para pagar'}</h4>
          <div class="sellplan">${others.map((ci) => { const co = G.companies[ci]; const n = plan[ci] || 0; return `<div class="sprow">
            <span class="tk" style="background:${co.color};color:${co.text}">${co.short}</span>
            <span class="spn">${fmt(co.price)} €<small>tienes ${p.shares[ci]}</small></span>
            <button class="sellb" data-sp="${ci}" data-d="-1" ${n ? '' : 'disabled'}>−</button><b class="spq">${n}</b>
            <button class="buyb" data-sp="${ci}" data-d="1" ${n < p.shares[ci] ? '' : 'disabled'}>+</button>
            <button class="ghost spall" data-sp="${ci}" data-d="all">Todas</button></div>`; }).join('')}</div>
          <div class="fsticky"><p class="hint">${got ? `Con lo que vendes: <b>${fmt(got)} €</b> · ` : ''}${miss ? `<span class="neg">Te faltan ${fmt(miss)} €</span>` : `Después de pagar te quedan <b>${fmt(have - item.debt)} €</b>`}</p>` : '<div class="fsticky">'}
          <button class="primary opt" id="fpay" ${ok ? '' : 'disabled'}>💸 Pagar ${fmt(item.debt)} € y quedármelas
            <small>${!canPay ? 'No te llega ni vendiendo todas tus otras acciones.' : ok ? 'Te las quedas (ahora a 100) por si rebotan.' : 'Elige arriba qué acciones vender hasta cubrir lo que falta.'}</small></button>
          <button class="secondary opt" id="fgive">🏳️ Entregar ${item.q === 1 ? 'mi acción' : `mis ${item.q} acciones`} y no pagar nada
            <small>Pierdes esas acciones (ahora valen ${fmt(item.q * c.price)} €), pero no pagas.</small></button>
        </div></div>`, { center: true });
        sheet.querySelectorAll('[data-sp]').forEach((b) => (b.onclick = () => {
          const ci = +b.dataset.sp;
          plan[ci] = b.dataset.d === 'all' ? p.shares[ci] : Math.max(0, Math.min(p.shares[ci], (plan[ci] || 0) + +b.dataset.d));
          const card = sheet.querySelector('.card'); const st = card ? card.scrollTop : 0;
          redraw = true; draw();
          const card2 = sheet.querySelector('.card'); if (card2) card2.scrollTop = st;
        }));
        document.getElementById('fpay').onclick = () => { closeSheet(); resolve({ choice: 'pay', plan: { ...plan } }); };
        document.getElementById('fgive').onclick = () => { closeSheet(); resolve({ choice: 'surrender' }); };
      };
      draw();
    });
  }

  // ======================= SUBASTA =======================
  async function runAuction() {
    E.openAuction(G);
    for (const p of G.players) {
      G.auctionTurn = p.id;
      save();
      if (p.isBot) { E.placeBid(G, p.id, Bots.auctionBid(G, p.id)); continue; }
      if (!isMine(p)) { const v = await remoteWait(p, 'bid'); E.placeBid(G, p.id, +v || 0); continue; }
      setPanel(() => '');
      E.placeBid(G, p.id, await askBid(p, humansCount() > 1));
    }
    G.auctionTurn = null;
    const res = E.closeAuction(G);
    G.lastAuction = res;
    if (ON && ON.host) ON.ui = Object.assign({}, ON.ui, { auction: { seq: G.round, res } });
    save();
    await showAuctionResult(res);
  }
  function auctionHead(a) {
    const c = G.companies[a.ci];
    return `<div class="lot"><span class="tk big" style="background:${c.color};color:${c.text}">${c.short}</span>
      <div><b>${a.qty} acciones de ${esc(c.name)}</b><small>Valen ${fmt(a.value)} € al precio de ahora</small></div></div>`;
  }
  // Puja a sobre cerrado de un jugador de este móvil.
  function askBid(p, passFirst) {
    const a = G.auction;
    return new Promise((resolve) => {
      const form = () => {
        const max = Math.floor(p.cash / 100) * 100;
        const can = max >= a.minBid;
        openSheet(`<div class="card auction"><div class="kind">🔨 Subasta · puja secreta</div><h3>${esc(p.name)}, ¿cuánto pujas?</h3>
          ${auctionHead(a)}
          <p class="hint">Puja mínima <b>${fmt(a.minBid)} €</b> · Tu dinero <b>${fmt(p.cash)} €</b>. Gana la puja más alta y paga lo que ha pujado.</p>
          ${can ? `<input id="bid" class="bigin" type="number" inputmode="numeric" step="100" min="${a.minBid}" max="${max}" value="${a.minBid}">
          <div class="seg bidq">${[[a.minBid, 'Mínima'], [Math.floor((a.value * 0.75) / 100) * 100, '75 %'], [a.value, 'Su valor'], [max, 'Todo']].filter(([v]) => v >= a.minBid && v <= max).map(([v, l]) => `<button data-v="${v}">${l}</button>`).join('')}</div>
          <button class="primary" id="go">Pujar</button>` : '<p class="hint neg">No tienes dinero para la puja mínima.</p>'}
          <button class="secondary" id="pass">No pujo</button></div>`, { center: true });
        const inp = document.getElementById('bid');
        sheet.querySelectorAll('.bidq button').forEach((b) => (b.onclick = () => { inp.value = b.dataset.v; }));
        if (document.getElementById('go')) document.getElementById('go').onclick = () => { closeSheet(); resolve(Math.max(0, Math.min(max, Math.floor((+inp.value || 0) / 100) * 100))); };
        document.getElementById('pass').onclick = () => { closeSheet(); resolve(0); };
      };
      if (!passFirst) return form();
      openSheet(`<div class="card"><div class="kind">🔨 Subasta</div><h3>Puja secreta de ${esc(p.name)}</h3>
        <p class="hint">Pásale el móvil a ${esc(p.name)}. Los demás, no miréis.</p>
        <button class="primary" id="go">Soy ${esc(p.name)}, pujar</button></div>`, { center: true });
      document.getElementById('go').onclick = form;
    });
  }
  function showAuctionResult(res) {
    const c = G.companies[res.ci];
    const bids = Object.entries(res.bids).map(([pid, v]) => ({ pid: +pid, v })).sort((x, y) => y.v - x.v);
    if (res.winner !== null) { FX.coin(); FX.vib(60); }
    return new Promise((resolve) => {
      openSheet(`<div class="card auction"><div class="kind">🔨 Resultado de la subasta</div>
        <h3>${res.winner !== null ? `¡${esc(G.players[res.winner].name)} se lleva el lote!` : 'Nadie se lleva el lote'}</h3>
        <div class="lot"><span class="tk big" style="background:${c.color};color:${c.text}">${c.short}</span><div><b>${res.qty} acciones de ${esc(c.name)}</b><small>Valían ${fmt(res.value)} €</small></div></div>
        <div class="ranklist">${bids.map((b) => `<div class="${b.pid === res.winner ? 'first' : ''}"><span>${esc(G.players[b.pid].name)}</span><b>${b.v ? fmt(b.v) + ' €' : 'No puja'}</b></div>`).join('')}</div>
        <button class="primary" id="ok">Seguir</button></div>`, { center: true });
      const t = setTimeout(() => { closeSheet(); resolve(); }, ON ? 15000 : 600000);
      document.getElementById('ok').onclick = () => { clearTimeout(t); closeSheet(); resolve(); };
    });
  }

  function setPanel(html, bind) {
    panel = { html, bind: bind || (() => {}) };
    renderGame();
  }

  // ======================= PANTALLA DE JUEGO =======================
  function renderGame() {
    if (!G) return;
    if (G.phase !== 'played') hideMoneyPop();
    const p = G.players[G.current];
    const n = G.companies.length;
    const progress = G.settings.mode === 'time'
      ? `<span id="clock">${clockText()}</span>`
      : `Ronda ${Math.min(G.round, G.settings.roundLimit)}/${G.settings.roundLimit}`;
    const axis = [2500, 2000, 1500, 1000, 500, 100].map((v) => `<span style="bottom:${((v / 100 - 1) / 25) * 100 + 2}%">${v >= 1000 ? v / 1000 + 'k' : v}</span>`).join('');
    const trackH = Math.max(180, Math.min(300, Math.round(window.innerHeight * 0.24)));
    // Fila de sectores encima del tablero (si están agrupados)
    let secRow = '';
    if (G.settings.sectors) {
      const groups = [];
      G.companies.forEach((c) => { const g = groups[groups.length - 1]; if (g && g.id === c.sector) g.k++; else groups.push({ id: c.sector, k: 1 }); });
      secRow = '<div></div>' + groups.map((g) => { const x = E.Cards.SECTORS.find((q) => q.id === g.id) || { ico: '', name: '' };
        return `<div class="sec" style="grid-column:span ${g.k}" title="${esc(x.name)}">${x.ico}${g.k > 1 || n <= 10 ? ` <span>${esc(g.k > 2 || n <= 8 ? x.name : x.name.split(' ')[0])}</span>` : ''}</div>`; }).join('');
    }
    // Mantener la posición de la lista al volver a pintar el mismo momento del turno (comprar varias veces seguidas)
    const viewKey = `${G.current}-${G.phase}-${G.cardsDrawn}-${G.round}`;
    const oldPA = app.querySelector('.panel-area');
    const keepScroll = oldPA && renderGame.lastKey === viewKey ? oldPA.scrollTop : 0;
    const keepWin = renderGame.lastKey === viewKey ? window.scrollY : 0;
    renderGame.lastKey = viewKey;
    app.innerHTML = `
      <div class="game" style="--track-h:${trackH}px;--n:${n}">
        <div class="topbar">
          <button id="menu" aria-label="Menú">☰</button>
          <div class="who">${progress} · ${p.isBot ? '🤖' : '🙂'} ${esc(p.name)}</div>
          <div class="tbr">${G.online && ON ? '<button id="emo" class="peekbtn" aria-label="Reacciones">😀</button>' : ''}${peekLeft().length ? `<button id="peek" class="peekbtn" aria-label="Próximas cartas">👁 ${peekLeft().length}</button>` : ''}</div>
        </div>
        <div class="board ${n > 7 ? 'dense' : ''}">
          ${secRow}
          <div></div>
          ${G.companies.map((c, i) => `<div class="head" style="background:${c.color};color:${c.text || '#111'}">${c.short}<small id="pr${i}">${fmt(display[i])}</small></div>`).join('')}
          <div class="axis">${axis}</div>
          ${G.companies.map((c, i) => `<div class="track" id="tr${i}"><div class="mid"></div>
            <div class="marker" id="mk${i}" style="background:${c.color};bottom:${((display[i] / 100 - 1) / 25) * 100}%"></div></div>`).join('')}
        </div>
        ${E.isFinalRound(G) && G.phase !== 'ended' ? '<div class="banner fire">🔥 Ronda final: subidas, bajadas y dividendos valen el doble</div>' : ''}
        ${matrixHtml()}
        <div class="panel-area">${panel ? panel.html() : ''}</div>
      </div>`;
    document.getElementById('menu').onclick = showMenu;
    const pk = document.getElementById('peek');
    if (pk) pk.onclick = showPeek;
    const em = document.getElementById('emo');
    if (em) em.onclick = toggleEmoBar;
    app.querySelectorAll('[data-pl]').forEach((b) => (b.onclick = () => showPortfolio(G.players[+b.dataset.pl])));
    if (panel) panel.bind();
    tutAfterRender();
    if (keepScroll) { const pa = app.querySelector('.panel-area'); if (pa) pa.scrollTop = keepScroll; }
    if (keepWin) window.scrollTo(0, keepWin);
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
          ${pl.shares.map((q) => `<td class="${q ? 'has' : 'zero'}">${q ? fmtK(q, 1000) : '·'}</td>`).join('')}
          <td class="money"><b>${fmtK(pl.cash, 100000)}</b><br><span>${fmtK(E.wealth(G, pl), 100000)}</span>${pl.debt ? `<br><em class="debt">debe ${fmtK(pl.debt, 100000)}</em>` : ''}</td></tr>`).join('')}</tbody>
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
  function resultPanel(p, pace, canNext = true) {
    return () => {
      const lp = G.lastPlay;
      const picks = Object.fromEntries((lp.card.items || []).filter((i) => i.choose).map((i) => [i.choose, i.ci]));
      const next = G.players[(G.current + 1) % G.players.length];
      return `<div class="turnbox">
        ${G.turnOps && G.turnOps.length ? `<div class="ops"><b>${esc(p.name)}</b> · ${esc(opsText(G.turnOps))}</div>` : ''}
        ${moneyBox(lp.events, moneyTitle(lp.events))}
        ${cardBox(lp.card, { owner: p.name, picks, moves: lp.moves })}
        ${canNext ? `<button class="primary" id="next">${G.current === G.players.length - 1 ? 'Fin de la ronda' : `Turno de ${esc(next.name)}`} ➜</button>`
          : `<p class="hint">Sigue en unos segundos…</p>`}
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
      case 'audit': return { cls: 'down', ico: '🏛', txt: `Paga a Hacienda el ${it.value} % de su dinero` };
      case 'sue': return { cls: 'down', ico: '⚖️', txt: `Te paga el ${it.value} % de su dinero` };
      case 'raid': return { cls: '', ico: '⚔️', txt: 'OPA hostil: le compras la mitad de su mayor paquete' };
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
      if (it.player) {
        const sel = picks && picks[it.choose] !== undefined ? picks[it.choose] : it.pid;
        target = sel !== null && sel !== undefined ? `<span class="grp">🎯 ${esc(G.players[sel].name)}</span>` : '<span class="choose">Elige jugador ⬇</span>';
      } else if (it.choose) {
        const sel = picks && picks[it.choose] !== undefined ? picks[it.choose] : null;
        target = sel !== null ? chip(sel) : '<span class="choose">Elige ⬇</span>';
      } else if (it.ci !== null && it.ci !== undefined) target = chip(it.ci);
      else if (it.group) target = `<span class="grp">${it.groupLabel ? it.groupLabel.charAt(0).toUpperCase() + it.groupLabel.slice(1) : (GROUP[it.group] || it.group)}</span>`;
      else target = '';
      let picker = '';
      if (pickable && it.player) {
        picker = `<div class="pickgrid players">${G.players.map((pl) => pl.id === G.current ? '' :
          `<button data-k="${it.choose}" data-ci="${pl.id}" class="${picks[it.choose] === pl.id ? 'on' : ''}">${pl.isBot ? '🤖' : '🙂'} ${esc(pl.name)}<small>${fmt(E.wealth(G, pl))} €</small></button>`).join('')}</div>`;
      } else if (pickable && it.choose) {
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
    </div>` + moneyBox(lp.events, moneyTitle(lp.events));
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
        <div><span>Total</span><b>${fmt(pl.cash + stockValue - (pl.debt || 0))} €</b></div>
      </div>
      ${pl.debt ? `<div class="hold"><i style="background:#e0565b"></i><span>🏦 Deuda con el banco</span><span></span><span class="down">−${fmt(pl.debt)} €</span></div>` : ''}
      ${held.length ? held.map((x) => `<div class="hold"><i style="background:${x.c.color}"></i><span>${esc(x.c.name)}</span>
        <span><b>${fmt(x.q)}</b> × ${fmt(x.c.price)}</span><span>${fmt(x.q * x.c.price)} €</span></div>`).join('')
        : '<div class="hold empty">Sin acciones</div>'}`;
  }

  function showPortfolio(pl) {
    openSheet(`<div class="card"><div class="kind">Cartera</div><h3>${pl.isBot ? '🤖 ' : ''}${esc(pl.name)}</h3>
      <div class="pf light">${portfolioHtml(pl)}</div><button class="primary" id="ok">Cerrar</button></div>`);
    document.getElementById('ok').onclick = closeSheet;
  }

  function tradePanel(p) {
    const stockValue = p.shares.reduce((sum, q, ci) => sum + q * G.companies[ci].price, 0);
    const stepOpts = [[1, '1'], [10, '10'], [100, '100'], [1000, '1k'], [10000, '10k'], [100000, '100k'], ['all', 'Todo']];
    return `<div class="turnbox">${steps(1)}
      ${G.settings.maxHoldings ? `<p class="hint">Puedes tener acciones de <b>${G.settings.maxHoldings} ${G.settings.maxHoldings === 1 ? 'empresa' : 'empresas'}</b> como máximo (ahora tienes ${p.shares.filter((q) => q > 0).length}). Vende todas las de una para cambiar.</p>` : ''}
      ${p.goal && isMine(p) ? `<div class="goalbox">🎯 <b>Tu objetivo secreto:</b> ${esc(p.goal.text)} <small>(+20 % al final)</small></div>` : ''}
      <div class="summary">
        <div><span>Tu dinero</span><b>${fmt(p.cash)} €</b></div>
        <div><span>Tus acciones</span><b>${fmt(stockValue)} €</b></div>
        <div><span>Total</span><b>${fmt(p.cash + stockValue - (p.debt || 0))} €</b></div>
      </div>
      ${G.settings.loans ? loanBox(p) : ''}
      <div class="stepbar"><span>Cantidad</span><div class="seg steps7">${stepOpts.map(([v, l]) => `<button data-step="${v}" class="${String(step) === String(v) ? 'on' : ''}">${l}</button>`).join('')}</div></div>` +
      G.companies.map((c, ci) => {
        const canBuy = E.maxBuy(G, p.id, ci);
        const buyQ = step === 'all' ? canBuy : Math.min(step, canBuy);
        const sellQ = step === 'all' ? p.shares[ci] : Math.min(step, p.shares[ci]);
        return `
        <div class="row">
          <div class="dot" style="background:${c.color}"></div>
          <div class="nm">${esc(c.name)}<small>${fmt(c.price)} €/acción${p.shares[ci] ? ` · valor ${fmt(p.shares[ci] * c.price)} €` : ''}${E.canHold(G, p.id, ci) ? '' : ' · 🔒 límite de empresas'}</small></div>
          <div class="own"><b>${fmtK(p.shares[ci])}</b><small>tienes</small></div>
          <div class="qty">
            <button class="sellb" data-s="${ci}" data-q="${sellQ}" ${sellQ ? '' : 'disabled'}>−${sellQ > 1 ? fmtK(sellQ, 1000) : ''}</button>
            <button class="buyb" data-b="${ci}" data-q="${buyQ}" ${buyQ ? '' : 'disabled'}>+${buyQ > 1 ? fmtK(buyQ, 1000) : ''}</button>
          </div>
        </div>`;
      }).join('') +
      `${G.online && ON && !ON.host ? '<p class="hint">Tiempo para tu turno: <b id="cd"></b></p>' : ''}<button class="primary endturn" id="endturn">🂠 Girar carta</button></div>`;
  }

  // Préstamos: pedir o devolver de 1.000 en 1.000 (o todo).
  function loanBox(p) {
    const maxL = E.maxLoan(G, p.id);
    const canRepay = Math.min(p.debt || 0, Math.floor(p.cash / 100) * 100);
    const ask = Math.min(1000, maxL), back = Math.min(1000, canRepay);
    const rate = G.settings.loanRate || 10;
    return `<div class="loanbox">
      <div class="lt">🏦 <b>Banco</b> · ${p.debt ? `debes <b class="down">${fmt(p.debt)} €</b> · intereses ${fmt(Math.max(100, Math.ceil((p.debt * rate) / 100 / 100) * 100))} €/ronda` : `te presta hasta ${fmt(maxL)} € al ${rate} % por ronda`}</div>
      <div class="lb">
        <button class="buyb" data-loan="${ask}" ${ask >= 100 ? '' : 'disabled'}>Pedir ${fmt(ask)}</button>
        <button class="sellb" data-loan="-${back}" ${back >= 100 ? '' : 'disabled'}>Devolver ${fmt(back)}</button>
        <button class="sellb" data-loan="-${canRepay}" ${canRepay > 1000 ? '' : 'disabled'}>Devolver ${canRepay > 1000 ? fmt(canRepay) : 'todo'}</button>
      </div></div>`;
  }

  function bindTrade(p) {
    const guest = ON && !ON.host;
    const act = (fn, a) => {
      try { fn(); if (guest) netSend({ t: 'act', device: myDevice, a }); save(); renderGame(); } catch (e) { toast(e.message); }
    };
    app.querySelectorAll('[data-b]').forEach((b) => (b.onclick = () => act(() => E.buy(G, p.id, +b.dataset.b, +b.dataset.q), { t: 'buy', ci: +b.dataset.b, q: +b.dataset.q })));
    app.querySelectorAll('[data-s]').forEach((b) => (b.onclick = () => act(() => E.sell(G, p.id, +b.dataset.s, +b.dataset.q), { t: 'sell', ci: +b.dataset.s, q: +b.dataset.q })));
    app.querySelectorAll('[data-loan]').forEach((b) => (b.onclick = () => {
      const v = +b.dataset.loan;
      act(() => (v > 0 ? E.borrow(G, p.id, v) : E.repay(G, p.id, -v)), { t: 'loan', amount: v });
    }));
    app.querySelectorAll('[data-step]').forEach((b) => (b.onclick = () => { step = b.dataset.step === 'all' ? 'all' : +b.dataset.step; renderGame(); }));
    document.getElementById('endturn').onclick = () => {
      if (guest) { netSend({ t: 'act', device: myDevice, a: { t: 'flip' } }); const b = document.getElementById('endturn'); b.disabled = true; b.textContent = 'Girando…'; }
      else release();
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

  // Dinero que se cobra o se paga, agrupado: una fila por jugador, una columna por acción y el total.
  function moneyRows(events) {
    const cols = []; const rows = new Map();
    const colOf = (key) => { if (!cols.includes(key)) cols.push(key); return key; };
    for (const ev of events || []) {
      let key = null; let amt = 0;
      if (ev.type === 'payout' || ev.type === 'dividend') { key = 'c' + ev.ci; amt = ev.amount; }
      else if (ev.type === 'penalty') { key = 'c' + ev.ci; amt = -ev.amount; }
      else if (ev.type === 'surrender') {
        const k2 = colOf('c' + ev.ci);
        const r = rows.get(ev.pid) || { pid: ev.pid, cells: {}, total: 0, notes: [], text: {} };
        r.text = r.text || {}; r.text[k2] = `entrega ${ev.qty}`;
        rows.set(ev.pid, r);
        continue;
      }
      else if (ev.type === 'tax' && ev.amount > 0) { key = 'tax'; amt = -ev.amount; }
      else if (ev.type === 'bonus') { key = 'bonus'; amt = ev.amount; }
      else if (ev.type === 'rescue') { key = 'rescue'; amt = ev.amount; }
      else if (ev.type === 'interest') { key = 'interest'; amt = -ev.amount; }
      else if (ev.type === 'sue') { key = 'sue'; amt = ev.amount; }
      else if (ev.type === 'auction') { key = 'auction'; amt = ev.amount; }
      else if (ev.type === 'raid' && ev.qty) {
        const add = (pid, v, note) => { colOf('raid'); const r = rows.get(pid) || { pid, cells: {}, total: 0, notes: [] }; r.cells.raid = (r.cells.raid || 0) + v; r.total += v; if (note) r.notes.push(note); rows.set(pid, r); };
        add(ev.pid, -ev.amount, `compra ${ev.qty} ${G.companies[ev.ci].short}`);
        add(ev.from, ev.amount, `vende ${ev.qty} ${G.companies[ev.ci].short}`);
        continue;
      }
      if (!key || !amt) continue;
      colOf(key);
      const r = rows.get(ev.pid) || { pid: ev.pid, cells: {}, total: 0, notes: [] };
      r.cells[key] = (r.cells[key] || 0) + amt;
      r.total += amt;
      if (ev.type === 'penalty' && (ev.sold || []).length) r.notes.push('vende ' + ev.sold.map((x) => `${x.qty} ${G.companies[x.ci].short}`).join(', '));
      if (ev.type === 'penalty' && ev.forgiven) r.notes.push(`se le perdonan ${fmt(ev.forgiven)} €`);
      if (ev.type === 'penalty' && ev.kept) r.notes.push(`paga y se queda sus ${ev.kept} ${G.companies[ev.ci].short}`);
      rows.set(ev.pid, r);
    }
    cols.sort((a, b) => (a[0] === 'c' ? +a.slice(1) : 99) - (b[0] === 'c' ? +b.slice(1) : 99));
    return { cols, rows: [...rows.values()].sort((a, b) => b.total - a.total) };
  }
  const signed = (v) => (v > 0 ? '+' : '−') + fmt(Math.abs(v));
  const signedK = (v) => (v > 0 ? '+' : '−') + fmtK(Math.abs(v), 100000);
  function moneyBox(events, title) {
    const { cols, rows } = moneyRows(events);
    if (!rows.length) return '';
    const head = (k) => ({ tax: '🏛', bonus: '🎁', rescue: '🛟 Rescate', interest: '🏦 Intereses', sue: '⚖️', auction: '🔨', raid: '⚔️ OPA' })[k] || chipSmall(+k.slice(1));
    const anyNeg = rows.some((r) => r.total < 0 || (r.text && Object.keys(r.text).length)), anyPos = rows.some((r) => r.total > 0);
    return `<div class="cashbox ${cols.length > 3 ? 'dense' : ''}">
      <div class="cashbox-t">${title || (anyPos && !anyNeg ? '💰 Cobran' : anyNeg && !anyPos ? '💸 Pagan' : '💰 Cobros y pagos')}${!title && cols.length === 1 ? ' ' + head(cols[0]) : ''}</div>
      <div class="cbscroll"><table>${cols.length > 1 ? `<thead><tr><th></th>${cols.map((k) => `<th>${head(k)}</th>`).join('')}<th>Total</th></tr></thead>` : ''}
      <tbody>${rows.map((r) => `<tr><td class="pn">${esc(G.players[r.pid].name)}${r.notes.length ? `<small>${esc(r.notes.join(' · '))}</small>` : ''}</td>
        ${cols.map((k) => r.text && r.text[k] && !r.cells[k] ? `<td class="down sur">${r.text[k]}</td>` : `<td class="${(r.cells[k] || 0) > 0 ? 'up' : (r.cells[k] || 0) < 0 ? 'down' : 'zero'}">${r.cells[k] ? signedK(r.cells[k]) : '·'}</td>`).join('')}
        ${cols.length > 1 ? `<td class="tot ${r.total > 0 ? 'up' : r.total < 0 ? 'down' : 'zero'}">${r.total ? signedK(r.total) : '0'}</td>` : ''}</tr>`).join('')}</tbody></table></div>${cols.length > 3 ? '<div class="cbhint">Desliza la tabla para ver todo ↔</div>' : ''}</div>`;
  }
  // Ventana flotante con el dinero de la carta del turno (se cierra al tocarla o al pasar de turno).
  let popKey = null;
  function moneyPop(events, key, title) {
    const html = moneyBox(events, title);
    if (!html || popKey === key) return;
    popKey = key;
    let el = document.getElementById('moneypop');
    if (!el) { el = document.createElement('div'); el.id = 'moneypop'; document.body.appendChild(el); }
    el.innerHTML = html + '<div class="pop-x">Tocar para cerrar</div>';
    el.className = 'show';
    el.onclick = hideMoneyPop;
    fxFor(events);
  }
  function hideMoneyPop() { const el = document.getElementById('moneypop'); if (el) el.className = ''; }
  function moneyTitle(events) {
    const atk = (events || []).find((e) => e.type === 'sue' || e.type === 'raid' || (e.type === 'tax' && e.audit));
    if (atk) return `⚔️ ¡Ataque de ${esc(G.players[G.current].name)}!`;
    const pay = (events || []).find((e) => e.type === 'payout');
    const pen = (events || []).find((e) => e.type === 'penalty');
    if (pay && !pen) return `💰 ¡Techo de ${G.companies[pay.ci].short}! Cobran`;
    const sur = (events || []).find((e) => e.type === 'surrender');
    if ((pen || sur) && !pay) return `📉 ¡${G.companies[(pen || sur).ci].short} toca suelo!`;
    return null;
  }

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
        ${r.roundCard ? cardBox(r.roundCard, { kind: 'Carta de mercado' }) : ''}${moneyBox(r.roundEvents)}
        ${r.sectorNews && r.sectorNews.length ? `<div class="sectornews">${r.sectorNews.map((nw) => `<div class="${nw.value > 0 ? 'up' : 'down'}"><b>${nw.kind === 'chain' ? 'Efecto en cadena' : '📰 Noticia de sector'}</b>${esc(nw.text)}</div>`).join('')}</div>` : ''}
        ${r.chainNews && r.chainNews.length ? `<div class="chainnews">${r.chainNews.map((t) => `<div>${esc(t)}</div>`).join('')}</div>` : ''}
        ${peekEv ? `<h4>👁 Las próximas ${peekEv.cards.length} cartas</h4>${peekList(peekEv.cards)}<p class="hint">Puedes volver a verlas con el botón 👁 de arriba.</p>` : ''}
        <h4>Así quedan las acciones</h4>
        <div class="pricegrid">${G.companies.map((c, ci) => {
          const d = sm.end[ci] - sm.start[ci];
          return `<div><span class="tk" style="background:${c.color};color:${c.text}">${c.short}</span><b>${fmt(sm.end[ci])}</b>
            <span class="${d > 0 ? 'up' : d < 0 ? 'down' : 'flat'}">${d > 0 ? '▲' : d < 0 ? '▼' : '='} ${d ? fmt(Math.abs(d)) : ''}</span></div>`;
        }).join('')}</div>
        <h4>Clasificación</h4>
        <div class="ranklist">${rk.map((x, i) => {
          const d = sm.wealthStart ? x.wealth - sm.wealthStart[x.id] : 0;
          return `<div class="${i === 0 ? 'first' : ''}"><span>${i + 1}. ${esc(x.name)}</span><span class="rk-r">${d ? `<em class="${d > 0 ? 'up' : 'down'}">${signed(d)} esta ronda</em>` : ''}<b>${fmt(x.wealth)} €</b></span></div>`;
        }).join('')}</div>
        <button class="primary" id="ok">${G.phase === 'ended' ? 'Ver resultado final' : `Empezar ronda ${sm.round + 1}`}</button>
      </div>`, { center: true });
      setTimeout(() => animateTo(G.companies.map((c) => c.price)), 250);
      setTimeout(() => fxFor(r.roundEvents), 400);
      setTimeout(() => tutTip('roundend'), 600);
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
    document.getElementById('m-exit').onclick = () => {
      closeSheet(); save();
      if (ON && !ON.host) { ON.room.leave(); ON = null; renderSetup(); return; }
      location.reload();
    };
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
    recordGame();
    recordDaily();
    const rk = E.ranking(G);
    const goalsHtml = G.goalResults ? `<h2 class="fh">🎯 Objetivos secretos</h2><div class="goals">${G.goalResults.map((g) =>
      `<div class="${g.done ? 'ok' : ''}"><b>${esc(G.players[g.pid].name)}</b><span>${esc(g.text)}</span><em>${g.done ? `✅ +${fmt(g.bonus)} €` : '❌'}</em></div>`).join('')}</div>` : '';
    const achHtml = (G.newAch || []).length ? `<h2 class="fh">🏅 Logros nuevos</h2><div class="goals">${G.newAch.map((x) =>
      x.list.map((id) => { const a = ACH.find((q) => q.id === id); return `<div class="ok"><b>${esc(x.name)}</b><span>${a.ico} ${esc(a.name)}: ${esc(a.desc)}</span></div>`; }).join('')).join('')}</div>` : '';
    const hist = [G.companies.map(() => G.settings.startPrice), ...G.history];
    const W = 320, H = 200, n = Math.max(1, hist.length - 1);
    const x = (i) => (i / n) * (W - 20) + 10;
    const y = (v) => H - 10 - ((v - 100) / 2400) * (H - 20);
    const paths = G.companies.map((c, ci) => `<polyline fill="none" stroke="${c.color}" stroke-width="2" points="${hist.map((h, i) => `${x(i)},${y(h[ci])}`).join(' ')}"/>`).join('');
    app.innerHTML = `<div class="final">
      <h1 class="logo">Fin de la partida</h1>
      <p class="tagline">${G.daily ? `📅 Reto del día ${fmtDate(G.daily + 'T12:00:00')} · ` : ''}${G.round - 1} rondas · ${G.cardsDrawn} cartas</p>
      ${G.daily ? dailyResultHtml() : ''}
      ${rk.map((r, i) => `<div class="rank ${i === 0 ? 'first' : ''}"><span>${i + 1}. ${esc(r.name)}</span><span>${fmt(r.wealth)} €</span></div>`).join('')}
      ${G.leaguePts && Object.keys(G.leaguePts).length ? `<div class="dailybox">🏆 Liga de ${seasonName(new Date().toISOString().slice(0, 7))}: ${Object.entries(G.leaguePts).map(([n, pts]) => `${esc(n)} +${pts}`).join(' · ')} <a href="#" id="seeleague">Ver liga</a></div>` : ''}
      ${goalsHtml}${achHtml}
      <h2 style="font-size:14px;color:var(--muted);margin:20px 0 8px">Evolución de las acciones</h2>
      <svg class="chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">
        <line x1="10" x2="${W - 10}" y1="${y(1000)}" y2="${y(1000)}" stroke="rgba(232,183,74,.4)" stroke-dasharray="4 4"/>${paths}</svg>
      <div class="legend">${G.companies.map((c) => `<span><i style="background:${c.color}"></i>${c.short} ${fmt(c.price)}</span>`).join('')}</div>
      ${wealthChart()}
      ${statsSummaryHtml()}
      <button class="primary whats" id="share">Compartir por WhatsApp</button>
      <button class="secondary" id="copy">Copiar resumen</button>
      <button class="primary" id="again" ${ON && !ON.host ? 'hidden' : ''}>${ON ? 'Revancha con la misma sala' : 'Jugar otra vez'}</button>
      <button class="secondary" id="stats2">🏆 Récords</button>
      <button class="secondary" id="home">Menú principal</button>
    </div>`;
    if (rk[0] && isMine(G.players[rk[0].id])) setTimeout(() => FX.rain(40), 300);
    tutShown = null; const te = document.getElementById('tut'); if (te) te.className = '';
    setTimeout(() => tutTip('end'), 800);
    document.getElementById('share').onclick = shareWhatsApp;
    document.getElementById('copy').onclick = copyShare;
    document.getElementById('stats2').onclick = showStats;
    const sl = document.getElementById('seeleague');
    if (sl) sl.onclick = (e) => { e.preventDefault(); showStats(); };
    document.getElementById('again').onclick = () => {
      if (ON && ON.host) { localStorage.removeItem(SAVE_KEY); ON.inGame = false; G = null; ON.ui = {}; pushLobby(); renderLobby(); return; }
      if (ON) { toast('El anfitrión decide la revancha'); return; }
      startGame();
    };
    document.getElementById('home').onclick = () => {
      localStorage.removeItem(SAVE_KEY);
      if (ON) { if (ON.host) netSend({ t: 'closed' }); leaveRoom(); }
      renderSetup();
    };
  }

  // Colores para los jugadores en la gráfica de fortuna
  const PLAYER_COLORS = ['#e8b74a', '#0b5ed7', '#e30613', '#2e9e3e', '#7b3fe4', '#ff7a00', '#00a6a6', '#e83e8c', '#1f1f1f', '#8b5a2b'];
  // Gráfica de la fortuna de cada jugador ronda a ronda
  function wealthChart() {
    const wh = G.wealthHistory || [];
    if (wh.length < 2) return '';
    const W = 320, H = 200, n = wh.length - 1;
    const max = Math.max(...wh.flat(), 1);
    const x = (i) => (i / n) * (W - 44) + 40;
    const y = (v) => H - 14 - (Math.max(0, v) / max) * (H - 28);
    const ticks = [0, max / 2, max].map((v) => `<text x="36" y="${y(v) + 4}" text-anchor="end" class="ax">${v >= 1e6 ? (v / 1e6).toFixed(1).replace('.', ',') + 'M' : v >= 1000 ? Math.round(v / 1000) + 'k' : Math.round(v)}</text>`).join('');
    const lines = G.players.map((p, pi) => `<polyline fill="none" stroke="${PLAYER_COLORS[pi % PLAYER_COLORS.length]}" stroke-width="2.5" stroke-linejoin="round" points="${wh.map((row, i) => `${x(i)},${y(row[pi])}`).join(' ')}"/>`).join('');
    return `<h2 style="font-size:14px;color:var(--muted);margin:20px 0 8px">Evolución de la fortuna de cada jugador</h2>
      <svg class="chart" viewBox="0 0 ${W} ${H}">${ticks}<line x1="40" x2="${W - 4}" y1="${y(0)}" y2="${y(0)}" stroke="var(--line)"/>${lines}</svg>
      <div class="legend">${G.players.map((p, pi) => `<span><i style="background:${PLAYER_COLORS[pi % PLAYER_COLORS.length]}"></i>${esc(p.name)} ${fmt(E.wealth(G, p))}</span>`).join('')}</div>`;
  }
  // Resumen estadístico: dividendos por acción y por jugador, cobros por techo y quién más ha pagado.
  function statsSummaryHtml() {
    const st = G.stats || {};
    const chip = (ci) => chipSmall(+ci);
    const name = (pid) => esc(G.players[+pid].name);
    const top = (obj, n) => Object.entries(obj || {}).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, n);
    const bar = (v, max) => `<span class="sbar"><i style="width:${Math.max(4, Math.round((v / max) * 100))}%"></i></span>`;
    let html = '';
    const div = st.div;
    if (div && div.total > 0) {
      const cos = top(div.byCo, 5); const mc = cos[0][1];
      html += `<h3 class="sth">💰 Acciones que más dividendos han repartido</h3><div class="stlist">${cos.map(([ci, v]) =>
        `<div>${chip(ci)}${bar(v, mc)}<b>${fmtK(v, 100000)} €</b></div>`).join('')}</div>`;
      const pls = top(div.byPl, 6);
      html += `<h3 class="sth">🤑 Quién más dividendos ha cobrado</h3><div class="stlist pl">${pls.map(([pid, v], i) =>
        `<div><span class="nm">${['🥇', '🥈', '🥉'][i] || ''} ${name(pid)}</span><b>${fmtK(v, 100000)} €</b>
          <small>${top(div.byPlCo[pid], 3).map(([ci, x]) => `${chip(ci)} ${fmtK(x, 100000)}`).join(' · ')}</small></div>`).join('')}</div>`;
    }
    const ceil = st.ceil;
    if (ceil && ceil.total > 0) {
      html += `<h3 class="sth">🚀 Cobros por pasar de 2.500</h3><div class="stlist pl">${top(ceil.byPl, 6).map(([pid, v]) =>
        `<div><span class="nm">${name(pid)}</span><b>${fmtK(v, 100000)} €</b><small>${top(ceil.byPlCo[pid], 3).map(([ci, x]) => `${chip(ci)} ${fmtK(x, 100000)}`).join(' · ')}</small></div>`).join('')}</div>`;
    }
    const kinds = [['floor', '📉 suelo'], ['tax', '🏛 Hacienda'], ['interest', '🏦 intereses'], ['sue', '⚖️ demandas']];
    const paid = {};
    kinds.forEach(([k]) => Object.entries((st[k] || {}).byPl || {}).forEach(([pid, v]) => { paid[pid] = (paid[pid] || 0) + v; }));
    const payers = top(paid, 6);
    if (payers.length) {
      html += `<h3 class="sth">💸 Quién más ha pagado</h3><div class="stlist pl">${payers.map(([pid, v]) =>
        `<div><span class="nm">${name(pid)}</span><b class="down">${fmtK(v, 100000)} €</b><small>${kinds.filter(([k]) => ((st[k] || {}).byPl || {})[pid]).map(([k, l]) => `${l} ${fmtK(st[k].byPl[pid], 100000)}`).join(' · ')}</small></div>`).join('')}</div>`;
    }
    return html ? `<h2 style="font-size:14px;color:var(--muted);margin:20px 0 8px">📊 Resumen de la partida</h2><div class="statsum">${html}</div>` : '';
  }
  function dailyResultHtml() {
    const d = getDaily()[G.daily];
    const rk = E.ranking(G);
    const pos = rk.findIndex((r) => !G.players[r.id].isBot);
    const first = d && pos >= 0 && d.wealth === rk[pos].wealth && d.pos === pos + 1;
    return `<div class="dailybox">${first ? `📅 Tu marca de hoy: <b>${fmt(d.wealth)} €</b> (${d.pos}º). Compártela y reta a tus amigos: hoy todos juegan las mismas cartas.`
      : d ? `📅 Tu marca de hoy sigue siendo <b>${fmt(d.wealth)} €</b> (${d.pos}º): solo cuenta el primer intento.` : ''}</div>`;
  }

  // ======================= REACCIONES (online) =======================
  const EMOS = ['😂', '🔥', '😱', '🤑', '😭', '👏', '😈', '🙏'];
  let lastEmo = 0;
  function toggleEmoBar() {
    let bar = document.getElementById('emobar');
    if (bar) { bar.remove(); return; }
    bar = document.createElement('div');
    bar.id = 'emobar';
    bar.innerHTML = EMOS.map((e) => `<button data-emo="${e}">${e}</button>`).join('');
    document.body.appendChild(bar);
    bar.querySelectorAll('[data-emo]').forEach((b) => (b.onclick = () => {
      if (Date.now() - lastEmo < 1200) return; // sin spam
      lastEmo = Date.now();
      const name = (ON && ON.name) || '';
      netSend({ t: 'emo', e: b.dataset.emo, name });
      showEmo(b.dataset.emo, name);
      bar.remove();
    }));
    setTimeout(() => { if (bar.isConnected) bar.remove(); }, 6000);
  }
  function showEmo(e, name) {
    if (!EMOS.includes(e)) return;
    const el = document.createElement('div');
    el.className = 'emofly';
    el.style.left = 15 + Math.random() * 60 + '%';
    el.innerHTML = `<span>${e}</span><small>${esc(String(name || '').slice(0, 14))}</small>`;
    document.body.appendChild(el);
    if (cfg.fx && navigator.vibrate) try { navigator.vibrate(30); } catch (x) { /* nada */ }
    setTimeout(() => el.remove(), 2600);
  }

  // ======================= ONLINE (cada uno desde su móvil) =======================
  // El móvil que crea la sala hace de «mesa»: tiene la partida, mueve a los bots y manda el estado a los demás.
  // Los demás solo envían sus acciones (comprar, vender, girar, elegir) y pintan el estado que reciben.
  const TURN_MS = 90000;        // tiempo máximo para el turno de un jugador online
  const AWAY_MS = 6000;         // si un jugador lleva este tiempo desconectado en su turno, juega un bot por él
  const ROOM_KEY = 'bolsa.sala.v1' + (DEV_PARAM ? '.' + DEV_PARAM : '');
  const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  let ON = null; // { code, host, name, room, peers, status, bots, lobby, seq, ui, deadline, pendingAct, inGame, roundSeen, picks }

  const peerOnline = (device) => !!ON && (device === myDevice || ON.peers.some((m) => m.device === device));
  const hostPeer = () => ON && ON.peers.find((m) => m.host);

  function openRoom(code, host, name) {
    if (ON && ON.room) ON.room.leave();
    ON = { code, host, name, peers: [], status: 'CONNECTING', bots: ON && ON.code === code ? ON.bots : [], lobby: null, seq: 0, ui: {}, deadline: null, pendingAct: null, inGame: false, roundSeen: null, picks: null, lastSeq: -1, joinedAt: Date.now() };
    const meta = { device: myDevice, name, host, at: Date.now() };
    ON.room = window.BolsaNet.join(code, meta, {
      onMsg: onNetMsg,
      onPresence: (list) => { ON.peers = list; onPeers(); },
      onStatus: (s) => {
        if (!ON) return;
        ON.status = s;
        if (s === 'SUBSCRIBED' && !host) netSend({ t: 'hello', device: myDevice });
        if (s === 'SUBSCRIBED' && host) pushAll();
        if (!ON.inGame) renderLobby();
      },
    });
    localStorage.setItem(ROOM_KEY, JSON.stringify({ code, host, name }));
    netTicker();
  }
  function leaveRoom() {
    if (ON && ON.room) ON.room.leave();
    ON = null;
    localStorage.removeItem(ROOM_KEY);
  }
  const netSend = (payload) => { if (ON && ON.room) ON.room.send(payload); };

  // --- Mesa (anfitrión) ---
  function lobbyPlayers() {
    const guests = ON.peers.filter((m) => !m.host && m.device !== myDevice).sort((a, b) => a.at - b.at);
    return [{ name: ON.name, device: myDevice, host: true }, ...guests.map((m) => ({ name: m.name, device: m.device })), ...ON.bots.map((b) => ({ name: b.name, bot: b.level }))].slice(0, 6);
  }
  function pushLobby() { if (ON && ON.host && !ON.inGame) netSend({ t: 'lobby', players: lobbyPlayers(), summary: settingsSummary() }); }
  let pushTimer = null;
  function pushState() {
    if (!ON || !ON.host || !ON.inGame || !G) return;
    if (pushTimer) return;
    pushTimer = setTimeout(() => {
      pushTimer = null;
      ON.seq++;
      netSend({ t: 'state', seq: ON.seq, G, ui: ON.ui, left: ON.deadline ? Math.max(0, ON.deadline - Date.now()) : null });
    }, 40);
  }
  const pushAll = () => (ON.inGame ? pushState() : pushLobby());

  function onPeers() {
    if (!ON) return;
    if (ON.host) { if (!ON.inGame) { pushLobby(); renderLobby(); } else if (G && G.phase !== 'ended' && display && app.querySelector('.game')) renderGame(); return; }
    if (!ON.inGame) renderLobby(); else guestView();
  }

  function onNetMsg(m) {
    if (!ON || !m) return;
    if (m.t === 'emo') { showEmo(m.e, m.name); return; }
    if (ON.host) {
      if (m.t === 'hello') pushAll();
      if (m.t === 'act') hostAct(m.device, m.a || {});
      return;
    }
    if (m.t === 'lobby') { ON.lobby = m; if (ON.inGame && (!G || G.phase === 'ended')) { ON.inGame = false; G = null; } if (!ON.inGame) renderLobby(); }
    if (m.t === 'closed') { leaveRoom(); renderSetup(); toast('El anfitrión ha cerrado la sala', 2500); }
    if (m.t === 'state') {
      if (m.seq <= ON.lastSeq && m.seq > 3) return;
      ON.lastSeq = m.seq;
      const first = !ON.inGame;
      const prev = display;
      G = m.G;
      ON.ui = m.ui || {};
      ON.deadline = m.left !== null && m.left !== undefined ? Date.now() + m.left : null;
      ON.inGame = true;
      if (first || !prev || prev.length !== G.companies.length) display = G.companies.map((c) => c.price);
      if (first && G.cardsDrawn === 0 && G.round === 1) showDraw();
      guestView();
    }
  }

  // Acción que llega del móvil de otro jugador.
  function hostAct(device, a) {
    const pa = ON.pendingAct;
    if (!pa || !G || G.players[pa.pid].device !== device) return;
    if (pa.kind === 'trade') {
      if (a.t === 'buy' || a.t === 'sell') {
        try { (a.t === 'buy' ? E.buy : E.sell)(G, pa.pid, +a.ci, +a.q); } catch (e) { /* jugada no válida: se ignora */ }
        save(); renderGame();
      }
      if (a.t === 'loan') {
        try { const v = +a.amount || 0; if (v > 0) E.borrow(G, pa.pid, v); else E.repay(G, pa.pid, -v); } catch (e) { /* no válida */ }
        save(); renderGame();
      }
      if (a.t === 'flip') finishPending();
    }
    if (pa.kind === 'picks' && a.t === 'picks') {
      const desc = E.pendingCard(G);
      const ok = desc && desc.choices.every((c) => a.picks && Number.isInteger(a.picks[c.key]) && a.picks[c.key] >= 0 && a.picks[c.key] < (c.player ? G.players.length : G.companies.length));
      if (ok) finishPending(a.picks);
    }
    if (pa.kind === 'next' && a.t === 'next') finishPending();
    if (pa.kind === 'bid' && a.t === 'bid') finishPending(Math.max(0, +a.amount || 0));
    if (pa.kind === 'floor' && a.t === 'floor' && (a.choice === 'pay' || a.choice === 'surrender')) finishPending({ choice: a.choice, plan: a.plan && typeof a.plan === 'object' ? a.plan : null });
  }
  function finishPending(v) {
    const pa = ON && ON.pendingAct;
    if (!pa) return;
    ON.pendingAct = null;
    ON.deadline = null;
    pa.res(v);
  }
  // Espera la acción de un jugador que juega en otro móvil.
  function remoteWait(p, kind) {
    return new Promise((res) => {
      ON.pendingAct = { pid: p.id, kind, res, since: Date.now(), awaySince: null };
      ON.deadline = kind === 'next' ? null : Date.now() + TURN_MS;
      if (kind === 'bid') setPanel(() => waitingPanel(G.players[G.auctionTurn]));
      else if (kind === 'floor') setPanel(() => waitingPanel(p));
      else if (kind !== 'next') setPanel(() => waitingPanel(p));
      save();
    });
  }
  // Cada segundo: cuenta atrás, y si el jugador se ha ido o se acaba el tiempo, juega el bot por él.
  let netTick = null;
  function netTicker() {
    if (netTick) return;
    netTick = setInterval(() => {
      if (!ON) { clearInterval(netTick); netTick = null; return; }
      const cd = document.getElementById('cd');
      if (cd) cd.textContent = ON.deadline ? Math.max(0, Math.ceil((ON.deadline - Date.now()) / 1000)) + ' s' : '';
      if (!ON.host) {
        const hb = document.getElementById('hostaway');
        if (hb) hb.classList.toggle('hidden', !!hostPeer() || !ON.inGame);
        return;
      }
      const pa = ON.pendingAct;
      if (!pa || !G) return;
      const p = G.players[pa.pid];
      const away = !peerOnline(p.device);
      pa.awaySince = away ? pa.awaySince || Date.now() : null;
      const gone = pa.awaySince && Date.now() - pa.awaySince > AWAY_MS;
      const late = ON.deadline && Date.now() > ON.deadline;
      if (!gone && !late) return;
      if (pa.kind === 'trade') {
        if (gone) { Bots.playTrades(G); toast(`${p.name} no está: juega un bot por él`); } else toast(`Se acabó el tiempo de ${p.name}`);
        finishPending();
      } else if (pa.kind === 'picks') finishPending(Bots.choosePicks(G, G.current));
      else if (pa.kind === 'bid') finishPending(0);
      else if (pa.kind === 'floor') finishPending({ choice: E.autoFloorChoice(G, G.floorPending[0]) });
      else if (gone) finishPending();
    }, 1000);
  }

  function settingsSummary() {
    const c = gameCfg();
    const dur = c.mode === 'rounds' ? `${c.roundLimit} rondas` : `${c.timeLimitMin} min`;
    const ex = EXTRAS.filter((x) => c[x[0]] && !PREFS.includes(x[0])).map((x) => x[1].split(' ')[0]).join('');
    return `${modeName()} · ${c.numCompanies} empresas · ${dur} · suelo ${c.floorPay === 'drop' ? 'lo que baje' : fmt(c.floorPay)} · ${fmt(c.startCash)} € iniciales · ${c.bankruptcy ? 'con' : 'sin'} bancarrota${c.maxHoldings ? ` · máx. ${c.maxHoldings} ${c.maxHoldings === 1 ? 'empresa' : 'empresas'} por jugador` : ''}${ex ? ' · extras ' + ex : ''}`;
  }


  function startOnlineGame() {
    const list = lobbyPlayers();
    const used = new Set();
    const players = list.map((p) => {
      let name = (p.name || 'Jugador').trim().slice(0, 14) || 'Jugador';
      let k = 2; const base = name;
      while (used.has(name)) name = `${base} ${k++}`;
      used.add(name);
      return { name, isBot: !!p.bot, level: p.bot || undefined, device: p.device || null };
    });
    const cfg = gameCfg();
    G = E.createGame({
      mode: cfg.mode, roundLimit: cfg.roundLimit, timeLimitMin: cfg.timeLimitMin,
      floorPay: cfg.floorPay, roundCards: cfg.roundCards, startCash: cfg.startCash, numCompanies: cfg.numCompanies,
      bankruptcy: !!cfg.bankruptcy, rescueCash: 1000, maxHoldings: +cfg.maxHoldings || 0,
      attacks: !!cfg.attacks, auctions: !!cfg.auctions, chains: !!cfg.chains, doubleFinal: !!cfg.doubleFinal, goals: !!cfg.goals,
      sectors: !!cfg.sectors, loans: !!cfg.loans,
    }, players);
    G.online = ON.code;
    ON.inGame = true;
    ON.ui = {};
    lastHuman = null;
    save();
    showDraw().then(runGame);
  }

  // --- Pantallas de sala ---
  function showOnline() {
    const me = cfg.players.find((p) => p.type === 'human');
    openSheet(`<div class="card"><div class="kind">Cada uno desde su móvil</div><h3>Jugar online</h3>
      <div class="field"><label>Tu nombre</label></div>
      <input id="on-name" class="bigin" maxlength="14" value="${esc((me && me.name) || '')}" placeholder="Tu nombre">
      <div class="stack" style="margin-top:12px">
        <button class="primary" id="on-create">Crear sala</button>
      </div>
      <div class="field" style="margin-top:16px"><label>¿Te han pasado un código?</label></div>
      <input id="on-code" class="bigin code" maxlength="5" placeholder="CÓDIGO" autocapitalize="characters" autocomplete="off">
      <div class="stack" style="margin-top:10px">
        <button class="secondary" id="on-join">Unirme a la sala</button>
        <button class="secondary" id="on-close">Cancelar</button>
      </div>
      <p class="hint" style="margin-top:12px">Hace falta internet. La partida usa la configuración de la pantalla de inicio (empresas, duración, reglas…).</p>
    </div>`, { center: true });
    const nameOf = () => {
      const n = document.getElementById('on-name').value.trim();
      if (!n) { toast('Escribe tu nombre'); return null; }
      if (me) { me.name = n; storeCfg(); }
      return n;
    };
    document.getElementById('on-close').onclick = closeSheet;
    document.getElementById('on-create').onclick = () => {
      const n = nameOf(); if (!n) return;
      const code = Array.from({ length: 5 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');
      closeSheet(); openRoom(code, true, n); renderLobby();
    };
    const codeIn = document.getElementById('on-code');
    codeIn.oninput = () => { codeIn.value = codeIn.value.toUpperCase().replace(/[^A-Z]/g, ''); };
    document.getElementById('on-join').onclick = () => {
      const n = nameOf(); if (!n) return;
      const code = codeIn.value.trim();
      if (code.length !== 5) { toast('El código tiene 5 letras'); return; }
      closeSheet(); openRoom(code, false, n); renderLobby();
      setTimeout(() => { if (ON && ON.code === code && !ON.host && !ON.lobby && !ON.inGame) renderLobby(); }, 6000);
    };
  }

  function renderLobby() {
    if (!ON || ON.inGame) return;
    stopTimer();
    const invite = () => {
      const t = `📈 ¡Juega a *La Bolsa* conmigo! Abre la app, toca «Jugar online» y entra con el código *${ON.code}*`;
      window.location.href = 'https://wa.me/?text=' + encodeURIComponent(t);
    };
    const connecting = ON.status !== 'SUBSCRIBED';
    const failed = ['CHANNEL_ERROR', 'TIMED_OUT', 'NO_LIB'].includes(ON.status);
    let body;
    if (ON.host) {
      const list = lobbyPlayers();
      body = `
        <div class="roomcode"><span>Código de la sala</span><b>${ON.code}</b></div>
        <button class="primary whats" id="lb-invite">Invitar por WhatsApp</button>
        <div class="panel"><h2>Jugadores (${list.length}/6)</h2>
          <div class="lobbylist">${list.map((p, i) => `<div><span>${p.bot ? '🤖' : '🙂'} ${esc(p.name)}${p.host ? ' <small>(tú, anfitrión)</small>' : ''}</span>
            ${p.bot ? `<select class="botlvl" data-botlvl="${i - (list.length - ON.bots.length)}">${[['facil', 'Fácil'], ['normal', 'Normal'], ['dificil', 'Difícil']].map(([v, l]) => `<option value="${v}" ${p.bot === v ? 'selected' : ''}>${l}</option>`).join('')}</select><button class="icon-btn" data-delbot="${i - (list.length - ON.bots.length)}" aria-label="Quitar">✕</button>` : '<span class="ok">●</span>'}</div>`).join('')}</div>
          ${list.length < 6 ? '<button class="ghost" id="lb-bot">+ Añadir bot</button>' : ''}
          <p class="hint">Los que tengan el código aparecerán aquí al entrar.</p>
        </div>
        <p class="hint">${esc(settingsSummary())}</p>
        <button class="primary" id="lb-start" ${list.length < 2 ? 'disabled' : ''}>${list.length < 2 ? 'Esperando jugadores…' : 'Empezar partida'}</button>
        <button class="secondary danger" id="lb-leave">Cerrar la sala</button>`;
    } else {
      const lb = ON.lobby;
      const notFound = !lb && Date.now() - ON.joinedAt > 5500 && !connecting;
      body = `
        <div class="roomcode"><span>Sala</span><b>${ON.code}</b></div>
        ${lb ? `<div class="panel"><h2>Jugadores (${lb.players.length}/6)</h2>
          <div class="lobbylist">${lb.players.map((p) => `<div><span>${p.bot ? '🤖' : '🙂'} ${esc(p.name)}${p.host ? ' <small>(anfitrión)</small>' : ''}${p.device === myDevice ? ' <small>(tú)</small>' : ''}</span></div>`).join('')}</div></div>
          <p class="hint">${esc(lb.summary || '')}</p>
          <p class="hint">Esperando a que el anfitrión empiece la partida…</p>`
        : notFound ? `<p class="hint">No encuentro la sala ${ON.code}. Revisa el código o pide que la vuelvan a abrir.</p>`
        : `<p class="hint">Entrando en la sala…</p>`}
        <button class="secondary danger" id="lb-leave">Salir de la sala</button>`;
    }
    app.innerHTML = `<div class="setup lobby">
      <h1 class="brand small"><img src="img/logo.png" alt="La Bolsa"></h1>
      ${failed ? '<p class="hint neg">No hay conexión con el servidor. Revisa internet; se reintenta solo.</p>' : connecting ? '<p class="hint">Conectando…</p>' : ''}
      ${body}</div>`;
    const $ = (id) => document.getElementById(id);
    if ($('lb-invite')) $('lb-invite').onclick = invite;
    if ($('lb-bot')) $('lb-bot').onclick = () => {
      const used = new Set(lobbyPlayers().map((p) => p.name));
      ON.bots.push({ name: botNames.find((n) => !used.has(n)) || 'Bot', level: 'normal' });
      pushLobby(); renderLobby();
    };
    app.querySelectorAll('[data-botlvl]').forEach((b) => (b.onchange = () => { ON.bots[+b.dataset.botlvl].level = b.value; pushLobby(); renderLobby(); }));
    app.querySelectorAll('[data-delbot]').forEach((b) => (b.onclick = () => { ON.bots.splice(+b.dataset.delbot, 1); pushLobby(); renderLobby(); }));
    if ($('lb-start')) $('lb-start').onclick = () => { if (lobbyPlayers().length >= 2) startOnlineGame(); };
    $('lb-leave').onclick = () => { if (ON.host) netSend({ t: 'closed' }); leaveRoom(); renderSetup(); };
  }

  // --- Vista de los invitados: pinta lo que manda la mesa y deja jugar cuando es tu turno ---
  function guestView() {
    if (!ON || ON.host || !G) return;
    if (G.phase === 'ended') {
      if (!app.querySelector('.final')) { closeSheet(); renderFinal(); }
      return;
    }
    const rs = ON.ui && ON.ui.roundEnd;
    if (rs && rs.seq !== ON.roundSeen) {
      ON.roundSeen = rs.seq;
      if (ON.roundSeen > 0) showRoundEnd(rs.r);
    }
    const au = ON.ui && ON.ui.auction;
    if (au && au.seq !== ON.auctionSeen) { ON.auctionSeen = au.seq; showAuctionResult(au.res); }
    if (G.floorAsk && (G.floorPending || []).length) {
      const fp = G.players[G.floorAsk.pid];
      if (isMine(fp) && ON.floorSent !== G.floorAsk.key) {
        ON.floorSent = G.floorAsk.key;
        askFloor(fp, G.floorPending[0]).then((ans) => netSend({ t: 'act', device: myDevice, a: { t: 'floor', choice: ans.choice, plan: ans.plan || null } }));
      }
      setPanel(() => waitingPanel(fp));
      return;
    }
    if (G.auction && G.auctionTurn !== null && G.auctionTurn !== undefined) {
      const bp = G.players[G.auctionTurn];
      if (isMine(bp) && ON.bidSent !== G.round + ':' + bp.id) {
        ON.bidSent = G.round + ':' + bp.id;
        askBid(bp, false).then((amount) => netSend({ t: 'act', device: myDevice, a: { t: 'bid', amount } }));
      }
      setPanel(() => waitingPanel(bp));
      return;
    }
    const p = G.players[G.current];
    const mine = isMine(p);
    if (G.phase !== 'played') hideMoneyPop();
    if (mine && G.phase === 'trade') setPanel(() => tradePanel(p), () => bindTrade(p));
    else if (mine && G.phase === 'card' && E.pendingCard(G).choices) guestPicks(p);
    else if (G.phase === 'played') {
      const k = 'played' + G.cardsDrawn;
      setPanel(resultPanel(p, 0, mine), () => { const nx = document.getElementById('next'); if (nx) nx.onclick = () => { netSend({ t: 'act', device: myDevice, a: { t: 'next' } }); nx.disabled = true; }; });
      if (ON.animated !== k) {
        ON.animated = k; setTimeout(() => animateTo(G.companies.map((c) => c.price)), 200);
        setTimeout(() => { if (G && G.phase === 'played' && 'played' + G.cardsDrawn === k) moneyPop(G.lastPlay.events, k, moneyTitle(G.lastPlay.events)); }, 700);
      }
      return;
    } else setPanel(() => waitingPanel(p));
    if (G.companies.some((c, i) => c.price !== display[i])) setTimeout(() => animateTo(G.companies.map((c) => c.price)), 150);
  }
  function guestPicks(p) {
    const desc = E.pendingCard(G);
    if (!ON.picks || ON.picks.card !== G.cardsDrawn) ON.picks = { card: G.cardsDrawn, v: {}, sent: false };
    const picks = ON.picks.v;
    const html = () => {
      const complete = desc.choices.every((c) => picks[c.key] !== undefined);
      return `<div class="turnbox">${steps(3)}
        ${cardBox(desc, { owner: p.name, picks, pickable: !ON.picks.sent })}
        <p class="hint">${desc.choices.map((c) => esc(c.label)).join(' · ')} · <span id="cd"></span></p>
        <button class="primary" id="apply" ${complete && !ON.picks.sent ? '' : 'disabled'}>${ON.picks.sent ? 'Enviando…' : complete ? 'Aplicar carta' : 'Elige las acciones de la carta'}</button>
      </div>`;
    };
    const bind = () => {
      app.querySelectorAll('[data-k]').forEach((b) => (b.onclick = () => { picks[b.dataset.k] = +b.dataset.ci; renderGame(); }));
      document.getElementById('apply').onclick = () => {
        if (!desc.choices.every((c) => picks[c.key] !== undefined)) return;
        ON.picks.sent = true;
        netSend({ t: 'act', device: myDevice, a: { t: 'picks', picks: { ...picks } } });
        renderGame();
      };
    };
    setPanel(html, bind);
  }

  // Panel de espera mientras juega otro (en su móvil o un bot).
  function waitingPanel(p) {
    const stepNo = G.phase === 'trade' ? 1 : G.phase === 'card' ? 3 : 2;
    const remote = !p.isBot && !isMine(p);
    const away = remote && !peerOnline(p.device);
    return `<div class="turnbox">${steps(stepNo)}
      <div class="bigturn">${p.isBot ? '🤖' : '🙂'} Juega <b>${esc(p.name)}</b></div>
      ${G.turnOps && G.turnOps.length ? `<div class="ops">${esc(opsText(G.turnOps))}</div>` : ''}
      <p class="hint">${G.floorAsk ? 'Está decidiendo si paga el suelo o entrega sus acciones…' : G.auction ? 'Está pujando en la subasta (puja secreta)…' : p.isBot ? 'El bot está jugando…' : away ? 'Se ha desconectado: si no vuelve, juega un bot por él.' : G.phase === 'card' ? 'Está eligiendo las acciones de la carta…' : 'Está comprando y vendiendo en su móvil…'}
        ${remote || (ON && !ON.host && !p.isBot) ? ' <b id="cd"></b>' : ''}</p>
      ${ON && !ON.host ? '<p class="hint neg hidden" id="hostaway">El anfitrión se ha desconectado. Esperando a que vuelva…</p>' : ''}
    </div>`;
  }

  // ======================= HOJA =======================
  function openSheet(html, opts = {}) {
    sheet.innerHTML = html;
    sheet.classList.toggle('center', !!opts.center);
    sheet.classList.remove('hidden');
  }
  function closeSheet() { sheet.classList.add('hidden'); sheet.innerHTML = ''; }

  window.addEventListener('resize', () => { if (G && G.phase !== 'ended' && app.querySelector('.game')) renderGame(); });
  if (/[?&]debug/.test(location.search)) window.__bolsa = { get G() { return G; }, renderGame };
  renderSetup();
  // Al abrir la app: si ya se inició sesión en Play Games, sincroniza en silencio
  if (Cloud.available() && Cloud.player()) Cloud.signIn(true).then((r) => { if (r && r.ok) cloudSync().catch(() => {}); });
})();
