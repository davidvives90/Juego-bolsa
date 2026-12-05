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

const ROUND_CARDS = [
    { title: 'Reparto de dividendos', text: 'Cada acción paga el 10 % de su precio.', effects: [{ target: 'all', op: 'dividendPct', value: 10 }] },
    { title: 'Lunes negro', text: 'Todas las acciones bajan 1.000.', effects: [add('all', -1000)] },
    { title: 'Martes de euforia', text: 'Todas las acciones suben 500.', effects: [add('all', 500)] },
    { title: 'Dividendo extraordinario', text: 'La acción más cara paga 300 por acción.', effects: [{ target: 'highest', op: 'dividend', value: 300 }] },
    { title: 'Hacienda', text: 'Cada jugador paga el 10 % de su efectivo.', effects: [{ op: 'tax', value: 10 }] },
    { title: 'Burbuja especulativa', effects: [add('top3', 700), add('bottom3', -300)] },
    { title: 'Crisis de deuda', text: 'Todas las acciones se dividen entre 2.', effects: [div('all')] },
    { title: 'Plan de rescate', text: 'Las acciones en 100 suben 400 y todas suben 100.', effects: [add('atFloor', 400), add('all', 100)] },
    { title: 'Dividendo fijo', text: 'Cada acción paga 100.', effects: [{ target: 'all', op: 'dividend', value: 100 }] },
    { title: 'Pánico en la bolsa', effects: [add('top3', -800)] },
    { title: 'Recuperación', effects: [add('bottom3', 800)] },
    { title: 'Normalización', text: 'Todas las acciones se acercan 500 a 1.000.', effects: [{ target: 'all', op: 'toward', value: 500 }] },
    { title: 'Subvención', text: 'Cada jugador recibe 500.', effects: [{ op: 'bonus', value: 500 }] },
    { title: 'Información privilegiada', text: 'Se enseñan las próximas 5 cartas que se van a girar.', effects: [{ op: 'peek', value: 5 }] },
    { title: 'Mercado alcista', text: 'Todas las acciones se multiplican por 1,5.', effects: [mul('all', 1.5)] },
  ];

  // --- Más influencia de los jugadores (v0.8): al menos el 80 % de las cartas de tirada tienen elección ---
  // A las cartas fijas se les convierte un movimiento en «Elige» (alternando subidas y bajadas) y, si mueven
  // 4 o más empresas, dos movimientos (uno que sube y otro que baja). Se dejan fijas unas pocas para variar.
  const KEEP_FIXED = new Set(['Escalera', 'Escalera inversa', 'Rotación de sectores', 'Rotación inversa', 'Día tranquilo', 'Vaivén']);
  const fmtN = (n) => Math.abs(n).toLocaleString('es-ES');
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

  // Empresas reales del IBEX 35, cada una con un color claramente distinto.
  const COMPANIES = [
    { name: 'Santander', short: 'SAN', color: '#e30613', text: '#ffffff' },
    { name: 'Iberdrola', short: 'IBE', color: '#2e9e3e', text: '#ffffff' },
    { name: 'Telefónica', short: 'TEF', color: '#0b5ed7', text: '#ffffff' },
    { name: 'Repsol', short: 'REP', color: '#ff7a00', text: '#1a1a1a' },
    { name: 'Inditex', short: 'ITX', color: '#1f1f1f', text: '#ffffff' },
    { name: 'CaixaBank', short: 'CABK', color: '#f5c400', text: '#1a1a1a' },
    { name: 'BBVA', short: 'BBVA', color: '#7b3fe4', text: '#ffffff' },
    { name: 'Ferrovial', short: 'FER', color: '#00a6a6', text: '#ffffff' },
    { name: 'Aena', short: 'AENA', color: '#e83e8c', text: '#ffffff' },
    { name: 'Endesa', short: 'ELE', color: '#8b5a2b', text: '#ffffff' },
  ];

  const api = { TURN_CARDS, ROUND_CARDS, COMPANIES };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.BolsaCards = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
