// Prueba online con transporte local (BroadcastChannel): anfitrión + invitado + bot.
const { chromium } = require(process.env.PW_PATH || 'playwright');
const OUT = process.argv[2] || '/tmp/on';
const DROP = process.argv[4] === 'drop';
const BASE = process.argv[3] || 'http://127.0.0.1:8765/index.html?net=local';
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 } });
  const errs = [];
  const mk = async (dev) => { const p = await ctx.newPage(); p.on('pageerror', (e) => errs.push(dev + ': ' + e.message)); p.on('console', (m) => { if (m.type() === 'error') errs.push(dev + ': ' + m.text()); }); await p.goto(BASE + '&dev=' + dev); return p; };
  const H = await mk('host'), V = await mk('guest');
  await H.click('[data-seg="numCompanies"] [data-v="4"]');
  await H.click('[data-seg="roundLimit"] [data-v="5"]');
  await H.click('[data-seg="pace"] [data-v="fast"]');
  await H.click('#online'); await H.fill('#on-name', 'Ana'); await H.click('#on-create');
  await H.waitForTimeout(800);
  const code = await H.$eval('.roomcode b', (e) => e.textContent);
  console.log('code', code);
  await V.click('#online'); await V.fill('#on-name', 'Bea'); await V.fill('#on-code', code); await V.click('#on-join');
  await V.waitForTimeout(2500);
  await H.click('#lb-bot');
  await H.waitForTimeout(600);
  await H.screenshot({ path: `${OUT}/1-host-lobby.png` });
  await V.screenshot({ path: `${OUT}/2-guest-lobby.png` });
  await H.click('#lb-start');
  await H.waitForTimeout(3500);
  for (const P of [H, V]) { const ok = await P.$('.card #ok:not(.hidden)'); if (ok) await ok.click(); }
  // Reacciones: el invitado manda un emoji y le sale al anfitrión
  await V.waitForTimeout(800);
  if (await V.$('#emo')) { await V.click('#emo'); await V.click('[data-emo="🔥"]'); await H.waitForTimeout(400); console.log('emoji en anfitrión:', !!(await H.$('.emofly'))); await H.screenshot({ path: `${OUT}/2b-emoji.png` }); }
  else console.log('emoji: sin botón');
  const shots = {};
  let guestTurns = 0;
  const tap = (P, sel) => P.click(sel, { timeout: 1500 }).catch(() => {});
  for (let i = 0; i < 600; i++) {
    if (DROP && guestTurns >= 1 && !V.isClosed()) { await V.close(); console.log('guest closed at', i); }
    const hf = await H.$('.final'), vf = V.isClosed() ? true : await V.$('.final');
    if (hf && vf) break;
    let acted = false;
    for (const [nm, P] of [['h', H], ['v', V]]) {
      if (P.isClosed()) continue;
      if (await P.$('#sheet:not(.hidden) #fgive')) { if (!shots.floor) { await P.screenshot({ path: `${OUT}/8-floor-${nm}.png` }); shots.floor = 1; } await tap(P, (await P.$('#fpay:not([disabled])')) && Math.random() < 0.5 ? '#fpay' : '#fgive'); acted = true; continue; }
      if (!(await P.$('#sheet:not(.hidden) #go')) && await P.$('#sheet:not(.hidden) #pass')) { await tap(P, '#sheet #pass'); acted = true; continue; }
      if (await P.$('#sheet:not(.hidden) #go')) { await tap(P, '#sheet #go'); acted = true; continue; }
      if (await P.$('#sheet:not(.hidden) .card #ok')) {
        if (!shots['round' + nm]) { await P.screenshot({ path: `${OUT}/5-round-${nm}.png` }); shots['round' + nm] = 1; }
        await tap(P, '#sheet .card #ok'); acted = true; continue;
      }
      if (await P.$('#endturn:not([disabled])')) {
        const buy = await P.$('[data-b]:not([disabled])'); if (buy) { await buy.click({timeout:1500}).catch(()=>{}); await P.waitForTimeout(200); }
        if (nm === 'v') { guestTurns++; if (!shots.vt) { await P.screenshot({ path: `${OUT}/3-guest-trade.png` }); await H.screenshot({ path: `${OUT}/3b-host-waiting.png` }); shots.vt = 1; } }
        await tap(P, '#endturn'); acted = true; continue;
      }
      if (await P.$('#apply')) {
        const keys = await P.$$eval('[data-k]', (bs) => [...new Set(bs.map((x) => x.dataset.k))]);
        for (const k of keys) { if (await P.$(`[data-k="${k}"].on`)) continue; const bt = await P.$(`[data-k="${k}"]:not([disabled])`); if (bt) { await bt.click({timeout:1500}).catch(()=>{}); await P.waitForTimeout(100); } }
        if (nm === 'v' && !shots.vp) { await P.screenshot({ path: `${OUT}/4-guest-picks.png` }); shots.vp = 1; }
        if (await P.$('#apply:not([disabled])')) { await tap(P, '#apply'); acted = true; }
        continue;
      }
      if (await P.$('#next')) {
        if (nm === 'v' && !shots.vn) { await P.screenshot({ path: `${OUT}/4b-guest-result.png` }); shots.vn = 1; }
        await tap(P, '#next'); acted = true; continue;
      }
    }
    await H.waitForTimeout(acted ? 250 : 400);
  }
  await H.screenshot({ path: `${OUT}/6-host-final.png`, fullPage: true });
  if (!V.isClosed()) await V.screenshot({ path: `${OUT}/7-guest-final.png`, fullPage: true });
  const hr = await H.$$eval('.final .rank', (r) => r.map((x) => x.textContent.replace(/\s+/g, ' ').trim()));
  const vr = V.isClosed() ? [] : await V.$$eval('.final .rank', (r) => r.map((x) => x.textContent.replace(/\s+/g, ' ').trim()));
  console.log('guestTurns', guestTurns, 'host', hr, 'guest', vr, 'same', JSON.stringify(hr) === JSON.stringify(vr));
  console.log('errors', errs);
  await b.close();
})();
