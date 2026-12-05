# La Bolsa

Juego de mesa de bolsa para Android, con bots y varios jugadores en el mismo móvil.

## Descargar el APK

Cada cambio en `main` compila el APK en GitHub Actions y lo publica en la release de su versión
(`vX.Y.Z`) como `la-bolsa-vX.Y.Z.apk`, con las notas de `CHANGELOG.md`. La última está en
[Releases](../../releases/latest). Para instalarlo, ábrelo en el móvil y permite instalar apps de origen desconocido.

**Sacar una versión nueva:** sube `version` en `package.json` y añade su sección `## X.Y.Z` en `CHANGELOG.md`.

## Reglas (versión 0.8)

- De 4 a 10 empresas reales del IBEX 35 (Santander, Iberdrola, Telefónica, Repsol, Inditex, CaixaBank, BBVA, Ferrovial, Aena y Endesa), cada una de un color. Cada una tiene una fila de 25 casillas, de 100 a 2.500 (de 100 en 100). Todas empiezan en 1.000.
- Cada jugador empieza con 3.000 (se puede cambiar a 5.000 o 10.000).
- Antes de empezar se sortea quién juega primero; después se sigue el orden de la mesa.
- Turno: **1.** el jugador compra o vende al precio del tablero; **2.** gira una **carta de tirada**; **3.** si la carta
  tiene elección («un punto»), elige la empresa (cualquiera menos las que nombra la carta), si no se aplica sola.
  Durante todo el turno se ven las acciones y el dinero de todos.
- Movimientos: ▲ sube, ▼ baja, ×2 dobla, ½ divide entre 2 redondeando a la baja (1.500 → 700),
  «todas las demás» (tres puntos) baja todas menos la que nombra la carta.
- Las empresas que nombra una carta se asignan al girarla, así el mazo sirve para cualquier número de empresas.
- Cuando todos han jugado, sale una **carta de mercado** (se puede desactivar): dividendos, lunes negro, Hacienda, crisis de deuda…
- **Suelo:** si una acción tendría que bajar de 100, se queda en 100 y cada dueño paga por acción lo que se elija al
  empezar: 200 (recomendado), 500, 1.000 o «lo que baje» por debajo de 100. Si no tiene dinero, vende primero a 100 las
  acciones de esa empresa y después las demás al precio del tablero; si ni así llega, paga lo que puede.
- **Techo:** si una acción tendría que pasar de 2.500, se queda en 2.500 y cada dueño cobra el exceso por acción
  (por ejemplo, ×2 estando en 2.500 paga 2.500 por acción).
- Los precios resultantes de ×2, ÷2, etc. se redondean a la casilla de 100 más cercana. El dinero va siempre de 100 en 100
  (dividendos, Hacienda y pagos se redondean a 100).
- 63 de las 74 cartas de tirada (85 %) tienen al menos una elección del jugador (qué empresa sube o baja).
- Carta de mercado «Información privilegiada»: enseña a todos las próximas 5 cartas; se pueden volver a ver con el botón 👁.
- Al terminar se puede compartir el resumen por WhatsApp. La app guarda en el móvil, sin cuentas, los récords de cada
  jugador (partidas jugadas y ganadas, mejor fortuna, media) y recuerda los nombres.
- Se compran y venden tantas acciones como se quiera mientras haya dinero (botones de 1, 5, 10, 50 o todo).
- La partida dura un número de rondas (5, 10, 15 o 20) o un tiempo (15, 30 o 60 minutos; al acabarse se cierra la ronda en curso).
  Una ronda = cada jugador juega su turno y sale la carta de fin de ronda.
- Cada jugador ve siempre su dinero, sus acciones y su total; tocando a un jugador se ve su cartera.
- **Online:** «Jugar online» crea una sala con código de 5 letras; cada jugador juega en su móvil. El móvil que crea la sala
  hace de mesa (lleva la partida y los bots) y envía el estado a los demás por Supabase Realtime (proyecto «La Bolsa»,
  sin base de datos). 90 s por turno; si alguien se desconecta, juega un bot por él.
- Gana quien tenga más dinero contando el valor de sus acciones al precio final.

## Estructura

- `www/js/net.js`: conexión online (Supabase Realtime; con `?net=local` usa BroadcastChannel para pruebas). `test/online.e2e.js` prueba una partida online completa (CI: «Prueba online»).

- `www/js/engine.js`: motor del juego, sin dependencias del navegador (servirá también para el modo online).
- `www/js/cards.js`: mazos de cartas (74 de tirada (63 con elección) + 6 de ataque opcionales, y 40 de mercado de fin de ronda). Para añadir o cambiar cartas basta con editar este archivo.
- `www/js/bots.js`: bots *fácil* (al azar) y *normal* (calcula lo que espera ganar con las cartas posibles).
- `www/js/ui.js`, `www/css/style.css`: interfaz.
- `android/`: proyecto Android generado con Capacitor.

## Desarrollo

```bash
npm ci
npm test                 # tests del motor
open www/index.html      # se puede jugar en el navegador
npx cap sync android     # copiar la web al proyecto Android (requiere Node 24)
```
