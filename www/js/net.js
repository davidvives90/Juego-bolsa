/* Conexión online: salas en tiempo real con Supabase (canales de difusión + presencia).
   Con ?net=local en la URL usa BroadcastChannel entre pestañas del mismo navegador (para pruebas). */
(function () {
  const SUPABASE_URL = 'https://qglbfkdllorvozaswxbr.supabase.co';
  const SUPABASE_KEY = 'sb_publishable_dROecGh3w-SFD_ND_zyimg_sRQd-QQF';
  let client = null;

  // h: { onMsg(payload), onPresence(listaDeMetas), onStatus(estado) }
  function supabaseRoom(code, meta, h) {
    if (!window.supabase) { setTimeout(() => h.onStatus('NO_LIB'), 0); return { send() {}, update() {}, leave() {} }; }
    if (!client) client = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false } });
    const ch = client.channel('bolsa-' + code, { config: { broadcast: { self: false }, presence: { key: meta.device } } });
    ch.on('broadcast', { event: 'm' }, ({ payload }) => h.onMsg(payload));
    ch.on('presence', { event: 'sync' }, () => {
      const st = ch.presenceState();
      h.onPresence(Object.values(st).map((arr) => arr[0]).filter(Boolean));
    });
    ch.subscribe(async (status) => {
      h.onStatus(status);
      if (status === 'SUBSCRIBED') { try { await ch.track(meta); } catch (e) { /* reintenta al reconectar */ } }
    });
    return {
      send: (payload) => ch.send({ type: 'broadcast', event: 'm', payload }),
      update: (m) => { meta = m; return ch.track(m); },
      leave: () => { try { client.removeChannel(ch); } catch (e) { /* nada */ } },
    };
  }

  function localRoom(code, meta, h) {
    const bc = new BroadcastChannel('bolsa-' + code);
    const seen = new Map(); // device -> { meta, t }
    let alive = true;
    const emit = () => h.onPresence([meta, ...[...seen.values()].map((x) => x.meta)]);
    bc.onmessage = (e) => {
      const d = e.data;
      if (d.k === 'pres') { const had = seen.has(d.meta.device); seen.set(d.meta.device, { meta: d.meta, t: Date.now() }); if (!had) emit(); }
      else if (d.k === 'bye') { seen.delete(d.device); emit(); }
      else if (d.k === 'm') h.onMsg(d.payload);
    };
    const beat = () => { if (!alive) return; bc.postMessage({ k: 'pres', meta }); };
    const iv = setInterval(() => {
      beat();
      let changed = false;
      for (const [dev, x] of seen) if (Date.now() - x.t > 3500) { seen.delete(dev); changed = true; }
      if (changed) emit();
    }, 1000);
    setTimeout(() => { h.onStatus('SUBSCRIBED'); beat(); emit(); }, 50);
    return {
      send: (payload) => { if (alive) bc.postMessage({ k: 'm', payload }); },
      update: (m) => { meta = m; beat(); emit(); },
      leave: () => { alive = false; clearInterval(iv); bc.postMessage({ k: 'bye', device: meta.device }); bc.close(); },
    };
  }

  window.BolsaNet = {
    join(code, meta, h) {
      const local = /[?&]net=local/.test(location.search);
      return (local ? localRoom : supabaseRoom)(code, meta, h);
    },
  };
})();
