/* Mazos de cartas del juego de bolsa.
 *
 * Cada carta tiene una lista de efectos que se aplican en orden.
 * target:  hueco de empresa (0, 1, 2…: al girar la carta se asigna a una empresa al azar) | 'all' | 'others' (todas menos las nombradas) | 'highest' | 'lowest' | 'top3' | 'bottom3' (las 3 más caras/baratas; con pocas empresas, la mitad)
 *          | 'atFloor' | 'atCeil' | {choose: 'a'} (empresa elegida por el jugador)
 * op:      'add' (sube/baja value €), 'mul' (×value), 'div' (÷value), 'set' (fija a value),
 *          'toward' (acerca a 1000 en value €), 'dividend' (paga value € por acción),
 *          'dividendPct' (paga value % del precio por acción), 'tax' (cada jugador paga value % de su efectivo),
 *          'bonus' (cada jugador recibe value €)
 * choices: [{key, label}] cuando el jugador tiene que elegir empresas (todas distintas).
 */
(function (root) {
  const add = (target, value) => ({ target, op: 'add', value });
  const mul = (target, value = 2) => ({ target, op: 'mul', value });
  const div = (target, value = 2) => ({ target, op: 'div', value });
  const ch = (key) => ({ choose: key });

  const TURN_CARDS = [
    { title: 'Resultados mixtos', effects: [add(0, 500), add(1, 500), add(2, -100)] },
    { title: 'Rumor de fusión', choices: [{ key: 'a', label: 'Elige la acción que sube 1.000' }, { key: 'b', label: 'Elige una acción que baja 200' }, { key: 'c', label: 'Elige otra acción que baja 200' }],
      effects: [add(ch('a'), 1000), add(ch('b'), -200), add(ch('c'), -200)] },
    { title: 'Contrato estrella', effects: [mul(3), add(4, -200), add(5, -200)] },
    { title: 'Escándalo contable', effects: [div(0), add(1, 300), add(2, 300)] },
    { title: 'Optimismo general', effects: [add('all', 200)] },
    { title: 'Pesimismo general', effects: [add('all', -100)] },
    { title: 'Nuevo mercado asiático', effects: [add(4, 700), add(1, -200), add(3, 100)] },
    { title: 'Información privilegiada', choices: [{ key: 'a', label: 'Elige la acción que se multiplica ×2' }, { key: 'b', label: 'Elige una acción que baja 200' }, { key: 'c', label: 'Elige otra acción que baja 200' }],
      effects: [mul(ch('a')), add(ch('b'), -200), add(ch('c'), -200)] },
    { title: 'Ataque bajista', choices: [{ key: 'a', label: 'Elige la acción que se divide ÷2' }, { key: 'b', label: 'Elige una acción que sube 300' }, { key: 'c', label: 'Elige otra acción que sube 300' }],
      effects: [div(ch('a')), add(ch('b'), 300), add(ch('c'), 300)] },
    { title: 'Rotación de sectores', effects: [add(0, 300), add(2, 300), add(4, 300), add(1, -200), add(3, -200), add(5, -200)] },
    { title: 'Rotación inversa', effects: [add(0, -200), add(2, -200), add(4, -200), add(1, 300), add(3, 300), add(5, 300)] },
    { title: 'Patente aprobada', effects: [add(5, 1000), add(0, -200), add(2, -200)] },
    { title: 'Récord de ventas', effects: [add(2, 1000), add(3, -200), add(5, -200)] },
    { title: 'Ola de calor', effects: [add(0, 1000), add(1, -200), add(4, -200)] },
    { title: 'Multa de la CNMV', effects: [add(1, -500), add(2, 400), add(5, 400)] },
    { title: 'Huelga de estibadores', effects: [add(4, -500), add(0, 400), add(3, 400)] },
    { title: 'Retirada de producto', effects: [add(3, -400), add(0, 200), add(1, 200), add(2, 200)] },
    { title: 'Corrección del mercado', effects: [add('highest', -200), add('lowest', 500), add('all', 100)] },
    { title: 'Convergencia', effects: [add('top3', -200), add('bottom3', 300)] },
    { title: 'Vuelta a la media', effects: [{ target: 'all', op: 'toward', value: 300 }] },
    { title: 'Día tranquilo', effects: [add(0, 100), add(1, 100), add(2, 100), add(3, -100), add(4, -100), add(5, -100)] },
    { title: 'Doble alegría', effects: [mul(1), mul(5), add(2, -300)] },
    { title: 'Doble caída', effects: [div(2), div(4), add(0, 600)] },
    { title: 'Apuesta del fondo', choices: [{ key: 'a', label: 'Elige una acción que sube 600' }, { key: 'b', label: 'Elige otra acción que sube 600' }, { key: 'c', label: 'Elige la acción que baja 400' }],
      effects: [add(ch('a'), 600), add(ch('b'), 600), add(ch('c'), -400)] },
    { title: 'Venta en corto', choices: [{ key: 'a', label: 'Elige una acción que baja 300' }, { key: 'b', label: 'Elige otra acción que baja 300' }, { key: 'c', label: 'Elige la acción que sube 800' }],
      effects: [add(ch('a'), -300), add(ch('b'), -300), add(ch('c'), 800)] },
    { title: 'Buen trimestre', effects: [add(1, 400), add(3, 400), add(5, 400)] },
    { title: 'Mal trimestre', effects: [add(0, -200), add(2, -200), add(4, -200)] },
    { title: 'Vaivén', effects: [add(2, 500), add(3, -200), add(4, 500), add(5, -200)] },
    { title: 'Intervención del Estado', effects: [{ target: 3, op: 'set', value: 1000 }, add(1, 200), add(0, -100)] },
    { title: 'Compra hostil', effects: [mul(0), div(5), add(2, 100)] },
    { title: 'Cambio de directiva', effects: [mul(4), div(1), add(3, -100)] },
    { title: 'Subvención europea', effects: [mul(2), div(3), add(5, 200)] },
    { title: 'Megafusión', choices: [{ key: 'a', label: 'Elige la acción que sube 1.500' }, { key: 'b', label: 'Elige una acción que baja 400' }, { key: 'c', label: 'Elige otra acción que baja 400' }, { key: 'd', label: 'Elige una tercera acción que baja 400' }],
      effects: [add(ch('a'), 1500), add(ch('b'), -400), add(ch('c'), -400), add(ch('d'), -400)] },
    { title: 'Euforia con excepción', effects: [add('all', 300), add(1, -400)] },
    { title: 'Caída con excepción', effects: [add('all', -200), add(4, 900)] },
    { title: 'Escalera', effects: [add(0, 200), add(1, 400), add(2, 600), add(3, -100), add(4, -200), add(5, -300)] },
    { title: 'Escalera inversa', effects: [add(0, -300), add(1, -200), add(2, -100), add(3, 600), add(4, 400), add(5, 200)] },
    { title: 'Rescate bancario', choices: [{ key: 'a', label: 'Elige una acción que sube 300' }, { key: 'b', label: 'Elige otra acción que sube 300' }, { key: 'c', label: 'Elige una tercera acción que sube 300' }],
      effects: [add('atFloor', 400), add(ch('a'), 300), add(ch('b'), 300), add(ch('c'), 300)] },
    { title: 'Toma de beneficios', choices: [{ key: 'a', label: 'Elige una acción que sube 200' }, { key: 'b', label: 'Elige otra acción que sube 200' }, { key: 'c', label: 'Elige la acción que baja 200' }],
      effects: [add('atCeil', -400), add(ch('a'), 200), add(ch('b'), 200), add(ch('c'), -200)] },
    { title: 'Alianza estratégica', effects: [add(3, 800), add(0, 800), add(5, -500)] },
    { title: 'Salida a Wall Street', effects: [mul(5), add(0, -200), add(1, -200), add(2, -200)] },
    { title: 'Desplome puntual', effects: [div(3), add(0, 200), add(1, 200), add(4, 200)] },
    // --- v0.3: cartas con elección de 1 o 2 acciones y el resto fijas ---
    { title: 'Rumor en el parqué', choices: [{ key: 'a', label: 'Elige la acción que sube 500' }],
      effects: [add(ch('a'), 500), add(3, -200), add(4, -200)] },
    { title: 'Chivatazo', choices: [{ key: 'a', label: 'Elige la acción que sube 800' }],
      effects: [add(ch('a'), 800), add(0, -200), add(5, -200)] },
    { title: 'Contrato del siglo', choices: [{ key: 'a', label: 'Elige la acción que se multiplica ×2' }],
      effects: [mul(ch('a')), add(1, -200), add(2, -200)] },
    { title: 'Auditoría sorpresa', choices: [{ key: 'a', label: 'Elige la acción que se divide ÷2' }],
      effects: [div(ch('a')), add(3, 400), add(4, 400)] },
    { title: 'Fondo soberano', choices: [{ key: 'a', label: 'Elige una acción que sube 600' }, { key: 'b', label: 'Elige otra acción que sube 600' }],
      effects: [add(ch('a'), 600), add(ch('b'), 600), add(5, -400)] },
    { title: 'Huida de capitales', choices: [{ key: 'a', label: 'Elige una acción que baja 300' }, { key: 'b', label: 'Elige otra acción que baja 300' }],
      effects: [add(ch('a'), -300), add(ch('b'), -300), add(0, 900)] },
    { title: 'OPA amistosa', choices: [{ key: 'a', label: 'Elige la acción que sube 1.000' }],
      effects: [add(ch('a'), 1000), add(2, -200), add(3, -200)] },
    { title: 'Informe demoledor', choices: [{ key: 'a', label: 'Elige la acción que baja 500' }],
      effects: [add(ch('a'), -500), add(1, 300), add(4, 300)] },
    { title: 'Mercado nervioso', choices: [{ key: 'a', label: 'Elige la acción que sube 500' }, { key: 'b', label: 'Elige la acción que baja 200' }],
      effects: [add(ch('a'), 500), add(ch('b'), -200), add(2, 200)] },
    { title: 'Todo o nada', choices: [{ key: 'a', label: 'Elige la acción que se multiplica ×2' }, { key: 'b', label: 'Elige la acción que se divide ÷2' }],
      effects: [mul(ch('a')), div(ch('b')), add(5, 300)] },
    { title: 'Subasta de frecuencias', choices: [{ key: 'a', label: 'Elige la acción que sube 700' }],
      effects: [add(ch('a'), 700), add(4, -200), add(1, -200), add(0, 100)] },
    { title: 'Reestructuración', choices: [{ key: 'a', label: 'Elige una acción que sube 400' }, { key: 'b', label: 'Elige otra acción que sube 400' }],
      effects: [add(ch('a'), 400), add(ch('b'), 400), add(3, -200), add(4, -200)] },
    { title: 'Venta masiva', choices: [{ key: 'a', label: 'Elige la acción que baja 400' }],
      effects: [add(ch('a'), -400), add(5, 400), add(2, 400)] },
    { title: 'Golpe de efecto', choices: [{ key: 'a', label: 'Elige la acción que sube 1.200' }],
      effects: [add(ch('a'), 1200), add(0, -300), add(1, -300)] },
    { title: 'Intervención selectiva', choices: [{ key: 'a', label: 'Elige la acción que vuelve a 1.000' }],
      effects: [{ target: ch('a'), op: 'set', value: 1000 }, add(3, 300), add(4, -200)] },
    { title: 'Ampliación de capital', choices: [{ key: 'a', label: 'Elige una acción que sube 300' }, { key: 'b', label: 'Elige otra acción que sube 300' }],
      effects: [add(ch('a'), 300), add(ch('b'), 300), add(1, -400)] },
    // --- v0.4: "tres puntos": sube una y bajan todas las demás ---
    { title: 'Lluvia de millones', effects: [add(0, 1000), add('others', -100)] },
    { title: 'Contrato récord', effects: [mul(0), add('others', -100)] },
    { title: 'Rescate público', effects: [add(0, 600), add('others', -100)] },
    { title: 'Fusión estrella', choices: [{ key: 'a', label: 'Elige la acción que sube 800 (las demás bajan 100)' }],
      effects: [add(ch('a'), 800), add('others', -100)] },
    { title: 'Euforia en un sector', choices: [{ key: 'a', label: 'Elige la acción que sube 600 (las demás bajan 100)' }],
      effects: [add(ch('a'), 600), add('others', -100)] },
    { title: 'Golpe de mercado', choices: [{ key: 'a', label: 'Elige la acción que sube 1.200 (las demás bajan 100)' }],
      effects: [add(ch('a'), 1200), add('others', -100)] },
    // --- v0.6: más cartas de ×2 y ÷2 ---
    { title: 'Doble o nada', effects: [mul(0), add('others', -100)] },
    { title: 'Mitad de precio', effects: [div(0), add(1, 300), add(2, 300)] },
    { title: 'Tú decides quién se dobla', choices: [{ key: 'a', label: 'Elige la acción que se multiplica ×2' }],
      effects: [mul(ch('a')), add(0, -200), add(1, -200)] },
    { title: 'Pelotazo doble', effects: [mul(0), mul(1), add(2, -300)] },
    { title: 'Desplome con rebote', effects: [div(0), add(1, 400), add(2, 400), add(3, 200)] },
    { title: 'Rebote', choices: [{ key: 'a', label: 'Elige la acción que se multiplica ×2 (las demás bajan 100)' }],
      effects: [mul(ch('a')), add('others', -100)] },
    { title: 'Recorte', choices: [{ key: 'a', label: 'Elige la acción que se divide ÷2 (las demás suben 100)' }],
      effects: [div(ch('a')), add('others', 100)] },
    { title: 'Racha alcista', effects: [mul(0), add(1, 200), add(2, -200)] },
    { title: 'Pinchazo', effects: [div(0), add(1, 200), add(2, 200), add(3, 200)] },
    { title: 'Duplicar o dividir', choices: [{ key: 'a', label: 'Elige la acción que se multiplica ×2' }, { key: 'b', label: 'Elige la acción que se divide ÷2' }],
      effects: [mul(ch('a')), div(ch('b')), add(0, 200)] },
  ];

const div2 = (target) => div(target, 2);
  const divd = (target, value) => ({ target, op: 'dividend', value });
  const toward = (target, value) => ({ target, op: 'toward', value });
  // 40 cartas de fin de ronda. Las que llevan huecos (0, 1, 2) afectan a empresas al azar; la mayoría son
  // moderadas y mueven solo algunas acciones. Unas pocas son muy agresivas o muy positivas y mueven todas.
  const ROUND_CARDS = [
    // --- Muy agresivas (todas o casi todas) ---
    { title: 'Lunes negro', text: 'Todas las acciones bajan 1.000.', effects: [add('all', -1000)] },
    { title: 'Crisis de deuda', text: 'Todas las acciones se dividen entre 2.', effects: [div2('all')] },
    { title: 'Pánico en la bolsa', effects: [add('top3', -800)] },
    { title: 'Hacienda', text: 'Cada jugador paga el 10 % de su efectivo.', effects: [{ op: 'tax', value: 10 }] },
    { title: 'Crac sectorial', effects: [div2(0), div2(1)] },
    // --- Muy positivas ---
    { title: 'Martes de euforia', text: 'Todas las acciones suben 500.', effects: [add('all', 500)] },
    { title: 'Mercado alcista', text: 'Todas las acciones se multiplican por 1,5.', effects: [mul('all', 1.5)] },
    { title: 'Recuperación', effects: [add('bottom3', 800)] },
    { title: 'Reparto de dividendos', text: 'Cada acción paga el 10 % de su precio.', effects: [{ target: 'all', op: 'dividendPct', value: 10 }] },
    { title: 'Subvención', text: 'Cada jugador recibe 500.', effects: [{ op: 'bonus', value: 500 }] },
    { title: 'Pelotazo', effects: [mul(0, 2)] },
    // --- Moderadas, solo algunas acciones ---
    { title: 'Información privilegiada', text: 'Se enseñan las próximas 5 cartas que se van a girar.', effects: [{ op: 'peek', value: 5 }] },
    { title: 'Resultados trimestrales', effects: [add(0, 300), add(1, -200)] },
    { title: 'Fusión bancaria', effects: [add(0, 400), add(1, 200)] },
    { title: 'Multa de Bruselas', effects: [add(0, -400)] },
    { title: 'Contrato millonario', effects: [add(0, 500)] },
    { title: 'Huelga general', effects: [add(0, -300), add(1, -200)] },
    { title: 'Dividendo a cuenta', effects: [divd(0, 200)] },
    { title: 'Recompra de acciones', effects: [add(0, 300)] },
    { title: 'Cambio de rating', effects: [add(0, 200), add(1, -200), add(2, 200)] },
    { title: 'Rebote técnico', effects: [add('lowest', 400)] },
    { title: 'Recogida de beneficios', effects: [add('highest', -400)] },
    { title: 'OPA amistosa', effects: [add(0, 600), add(1, -100)] },
    { title: 'Escándalo en el consejo', effects: [add(0, -500)] },
    { title: 'Subida de tipos', effects: [add(0, 300), add(1, -200), add(2, -200)] },
    { title: 'Bajada de tipos', effects: [add(0, 300), add(1, 200)] },
    { title: 'Récord de ventas', effects: [add(0, 400), divd(0, 100)] },
    { title: 'Rotación de cartera', effects: [add(0, 300), add(1, -300)] },
    { title: 'Dividendo especial', effects: [divd(0, 300)] },
    { title: 'Ciberataque', effects: [add(0, -400), add(1, 100)] },
    { title: 'Nuevo consejero delegado', effects: [add(0, 300)] },
    { title: 'Dimite el presidente', effects: [add(0, -300)] },
    { title: 'Entra en el IBEX', effects: [add(0, 500), add(1, -200)] },
    { title: 'Analistas optimistas', effects: [add(0, 200), add(1, 200)] },
    { title: 'Analistas pesimistas', effects: [add(0, -200), add(1, -200)] },
    { title: 'Calma en el parqué', effects: [toward(0, 300), toward(1, 300)] },
    { title: 'Doble o nada', effects: [mul(0, 2), div2(1)] },
    { title: 'Viento de cola', effects: [mul(0, 1.5)] },
    { title: 'Tormenta perfecta', effects: [div2(0), add(1, 300)] },
    { title: 'Dividendos del sector', effects: [divd(0, 100), divd(1, 100)] },
  ];

  // Cartas de ataque (opcionales): el que gira la carta elige a otro jugador.
  const pl = (key) => ({ player: key });
  const ATTACK_CARDS = [
    { title: 'Inspección de Hacienda', attack: true, choices: [{ key: 'v', label: 'Elige al jugador que inspecciona Hacienda', player: true }],
      effects: [{ target: pl('v'), op: 'audit', value: 20 }] },
    { title: 'Demanda judicial', attack: true, choices: [{ key: 'v', label: 'Elige al jugador al que demandas', player: true }],
      effects: [{ target: pl('v'), op: 'sue', value: 10 }] },
    { title: 'OPA hostil', attack: true, choices: [{ key: 'v', label: 'Elige al jugador al que le lanzas la OPA', player: true }],
      effects: [{ target: pl('v'), op: 'raid', value: 50 }] },
  ];

  // --- Más influencia de los jugadores (v0.8): al menos el 80 % de las cartas de tirada tienen elección ---
  // A las cartas fijas se les convierte un movimiento en «Elige» (alternando subidas y bajadas) y, si mueven
  // 4 o más empresas, dos movimientos (uno que sube y otro que baja). Se dejan fijas unas pocas para variar.
  const KEEP_FIXED = new Set(['Escalera', 'Escalera inversa', 'Rotación de sectores', 'Rotación inversa', 'Día tranquilo', 'Vaivén']);
  const fmtN = (n) => String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  function choiceLabel(e, first) {
    const which = first ? 'la acción' : 'otra acción';
    if (e.op === 'add') return `Elige ${which} que ${e.value > 0 ? 'sube' : 'baja'} ${fmtN(e.value)}`;
    if (e.op === 'mul') return `Elige ${which} que se multiplica ×${String(e.value).replace('.', ',')}`;
    if (e.op === 'div') return `Elige ${which} que se divide ÷${e.value}`;
    if (e.op === 'set') return `Elige ${which} que vuelve a ${fmtN(e.value)}`;
    return `Elige ${which}`;
  }
  const isUp = (e) => (e.op === 'add' && e.value > 0) || e.op === 'mul';
  const isDown = (e) => (e.op === 'add' && e.value < 0) || e.op === 'div';
  TURN_CARDS.forEach((card, i) => {
    if (card.choices || KEEP_FIXED.has(card.title)) return;
    const numeric = card.effects.filter((e) => typeof e.target === 'number');
    if (!numeric.length) return;
    const slots = [...new Set(numeric.map((e) => e.target))];
    const pick = [];
    const up = numeric.find(isUp), down = numeric.find(isDown);
    const prefer = i % 2 === 0 ? [up, down] : [down, up];
    if (prefer[0]) pick.push(prefer[0]); else if (prefer[1]) pick.push(prefer[1]); else pick.push(numeric[0]);
    if (slots.length >= 4) { const other = prefer.find((x) => x && x.target !== pick[0].target); if (other) pick.push(other); }
    card.choices = [];
    pick.forEach((e, k) => {
      const key = 'abcd'[k];
      const slot = e.target;
      card.choices.push({ key, label: choiceLabel(e, k === 0) });
      card.effects = card.effects.map((x) => (x.target === slot ? { ...x, target: { choose: key } } : x));
    });
  });

  // Sectores (para agrupar el tablero y para las noticias de sector).
  const SECTORS = [
    { id: 'banca', name: 'Banca y seguros', ico: '🏦' },
    { id: 'energia', name: 'Energía', ico: '⚡' },
    { id: 'tecno', name: 'Telecos y tecnología', ico: '📡' },
    { id: 'consumo', name: 'Consumo y salud', ico: '🛍️' },
    { id: 'obras', name: 'Construcción e industria', ico: '🏗️' },
    { id: 'viajes', name: 'Turismo y transporte', ico: '✈️' },
  ];

  // Empresas reales del IBEX 35, cada una con un color claramente distinto.
  // Las 10 primeras son las de siempre (modo Clásico y Broker); el modo Avanzado llega hasta 25.
  const COMPANIES = [
    { name: 'Santander', short: 'SAN', color: '#e30613', text: '#ffffff', sector: 'banca' },
    { name: 'Iberdrola', short: 'IBE', color: '#2e9e3e', text: '#ffffff', sector: 'energia' },
    { name: 'Telefónica', short: 'TEF', color: '#0b5ed7', text: '#ffffff', sector: 'tecno' },
    { name: 'Repsol', short: 'REP', color: '#ff7a00', text: '#1a1a1a', sector: 'energia' },
    { name: 'Inditex', short: 'ITX', color: '#1f1f1f', text: '#ffffff', sector: 'consumo' },
    { name: 'CaixaBank', short: 'CABK', color: '#f5c400', text: '#1a1a1a', sector: 'banca' },
    { name: 'BBVA', short: 'BBVA', color: '#7b3fe4', text: '#ffffff', sector: 'banca' },
    { name: 'Ferrovial', short: 'FER', color: '#00a6a6', text: '#ffffff', sector: 'obras' },
    { name: 'Aena', short: 'AENA', color: '#e83e8c', text: '#ffffff', sector: 'viajes' },
    { name: 'Endesa', short: 'ELE', color: '#8b5a2b', text: '#ffffff', sector: 'energia' },
    { name: 'IAG', short: 'IAG', color: '#c1121f', text: '#ffffff', sector: 'viajes' },
    { name: 'Cellnex', short: 'CLNX', color: '#1d3557', text: '#ffffff', sector: 'tecno' },
    { name: 'ACS', short: 'ACS', color: '#6c757d', text: '#ffffff', sector: 'obras' },
    { name: 'Naturgy', short: 'NTGY', color: '#f4a261', text: '#1a1a1a', sector: 'energia' },
    { name: 'Grifols', short: 'GRF', color: '#4cc9f0', text: '#1a1a1a', sector: 'consumo' },
    { name: 'Sabadell', short: 'SAB', color: '#3a86ff', text: '#ffffff', sector: 'banca' },
    { name: 'Amadeus', short: 'AMS', color: '#9d4edd', text: '#ffffff', sector: 'tecno' },
    { name: 'Meliá', short: 'MEL', color: '#d4a373', text: '#1a1a1a', sector: 'viajes' },
    { name: 'Acciona', short: 'ANA', color: '#b5179e', text: '#ffffff', sector: 'obras' },
    { name: 'Mapfre', short: 'MAP', color: '#9b2226', text: '#ffffff', sector: 'banca' },
    { name: 'Redeia', short: 'RED', color: '#80b918', text: '#1a1a1a', sector: 'energia' },
    { name: 'Indra', short: 'IDR', color: '#14213d', text: '#ffffff', sector: 'tecno' },
    { name: 'Rovi', short: 'ROVI', color: '#06d6a0', text: '#1a1a1a', sector: 'consumo' },
    { name: 'ArcelorMittal', short: 'MTS', color: '#495057', text: '#ffffff', sector: 'obras' },
    { name: 'Bankinter', short: 'BKT', color: '#ff9f1c', text: '#1a1a1a', sector: 'banca' },
  ];

  // Noticias de sector (extra «Sectores»): mueven a todas las empresas de un sector y, a veces,
  // dejan una consecuencia en cadena para otro sector al final de la ronda siguiente.
  const SECTOR_NEWS = [
    { ico: '🏦', title: 'El BCE sube los tipos de interés', sector: 'banca', value: 300, next: { sector: 'obras', value: -300, text: 'las hipotecas caras frenan la construcción' } },
    { ico: '🏦', title: 'El BCE baja los tipos de interés', sector: 'banca', value: -200, next: { sector: 'obras', value: 300, text: 'vuelven las grúas: crédito barato para obras' } },
    { ico: '🕵️', title: 'Escándalo de comisiones en la banca', sector: 'banca', value: -400 },
    { ico: '💶', title: 'Récord de beneficios en los bancos', sector: 'banca', value: 400, next: { sector: 'banca', value: 200, text: 'los bancos reparten más y siguen subiendo' } },
    { ico: '🛢️', title: 'Se dispara el precio del petróleo', sector: 'energia', value: 400, next: { sector: 'viajes', value: -400, text: 'el combustible caro hunde a las aerolíneas y hoteles' } },
    { ico: '🛢️', title: 'Se hunde el precio del petróleo', sector: 'energia', value: -400, next: { sector: 'viajes', value: 300, text: 'viajar sale más barato' } },
    { ico: '🌞', title: 'Verano récord de sol y viento', sector: 'energia', value: 300 },
    { ico: '⚖️', title: 'Nuevo impuesto a las eléctricas', sector: 'energia', value: -300, next: { sector: 'consumo', value: 200, text: 'baja la luz y la gente gasta más' } },
    { ico: '🤖', title: 'Fiebre por la inteligencia artificial', sector: 'tecno', value: 500, next: { sector: 'tecno', value: -300, text: 'algunos inversores recogen beneficios' } },
    { ico: '🔓', title: 'Gran ciberataque mundial', sector: 'tecno', value: -400, next: { sector: 'banca', value: -200, text: 'los bancos también sufren el ataque' } },
    { ico: '📶', title: 'Subasta del 6G: contratos millonarios', sector: 'tecno', value: 300 },
    { ico: '🛍️', title: 'Rebajas de récord', sector: 'consumo', value: 300, next: { sector: 'viajes', value: 200, text: 'con el dinero ahorrado, la gente viaja' } },
    { ico: '💊', title: 'Se aprueba un medicamento estrella', sector: 'consumo', value: 400 },
    { ico: '📉', title: 'Cae el consumo de las familias', sector: 'consumo', value: -300, next: { sector: 'banca', value: -200, text: 'suben los impagos en los bancos' } },
    { ico: '🏗️', title: 'Plan europeo de infraestructuras', sector: 'obras', value: 400, next: { sector: 'energia', value: 200, text: 'las obras necesitan mucha energía' } },
    { ico: '🧱', title: 'Se dispara el precio del acero', sector: 'obras', value: -300 },
    { ico: '🏠', title: 'Boom de la vivienda', sector: 'obras', value: 300, next: { sector: 'banca', value: 300, text: 'los bancos firman hipotecas sin parar' } },
    { ico: '✈️', title: 'Año récord de turistas', sector: 'viajes', value: 400, next: { sector: 'consumo', value: 200, text: 'los turistas llenan las tiendas' } },
    { ico: '🌋', title: 'Una nube de ceniza cierra los aeropuertos', sector: 'viajes', value: -500 },
    { ico: '🚆', title: 'Huelga general de transporte', sector: 'viajes', value: -300, next: { sector: 'consumo', value: -200, text: 'las tiendas notan la huelga' } },
  ];

  // Las de ataque van al final del mazo de tirada (dos de cada); solo entran si la opción está activada.
  ATTACK_CARDS.forEach((c) => { TURN_CARDS.push(c); TURN_CARDS.push({ ...c }); });
  const api = { TURN_CARDS, ROUND_CARDS, COMPANIES, SECTORS, SECTOR_NEWS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.BolsaCards = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
