/* Nube con Google Play Games (preparado). Si el plugin nativo «PlayGames» no está en el APK, todo responde «no disponible»
   y la app sigue guardando solo en el móvil. */
(function () {
  const plugin = () => (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.PlayGames) || null;
  const KEY = 'bolsa.nube.v1';
  const state = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } };
  const setState = (s) => localStorage.setItem(KEY, JSON.stringify(s));
  window.BolsaCloud = {
    available: () => !!plugin(),
    player: () => state().player || null,
    async signIn(silent) {
      const pg = plugin();
      if (!pg) return { ok: false, reason: 'unavailable' };
      try {
        const r = await pg.signIn({ silent: !!silent });
        if (r && r.ok) setState({ ...state(), player: { name: r.name, id: r.id } });
        return r || { ok: false };
      } catch (e) { return { ok: false, reason: String(e && e.message) }; }
    },
    async load() {
      const pg = plugin();
      if (!pg || !state().player) return null;
      try { const r = await pg.load(); return r && r.data ? JSON.parse(r.data) : null; } catch (e) { return null; }
    },
    async save(data) {
      const pg = plugin();
      if (!pg || !state().player) return false;
      try { await pg.save({ data: JSON.stringify(data) }); setState({ ...state(), savedAt: Date.now() }); return true; } catch (e) { return false; }
    },
    signOutLocal() { setState({}); },
  };
})();
