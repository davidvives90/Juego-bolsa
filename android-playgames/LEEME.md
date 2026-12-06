# Google Play Games en La Bolsa (preparado, sin activar)

La app ya tiene la parte web lista (`www/js/cloud.js`): botón de iniciar sesión en «Liga, récords y estadísticas»,
y guardado/carga en la nube de récords, liga, logros y retos del día (se mezclan con lo del móvil, nunca se pierde nada).
Mientras el plugin nativo no esté activado, el botón explica que llegará con la versión de Google Play.

## Lo que tiene que hacer David
1. Cuenta de desarrollador en Google Play Console (pago único de 25 $ y verificación de identidad).
2. Crear la app «La Bolsa» con el paquete `com.davidvives.bolsa`.
3. En Play Console → Play Games Services → Configuración: crear el proyecto de juegos, activar **Juegos guardados**,
   y crear la credencial de Android con el paquete y la **huella SHA-1** de la firma de la app.
4. Pasar el **ID del proyecto de juegos** (un número largo).

## Lo que hace Claude después
1. Copiar `PlayGamesPlugin.java` a `android/app/src/main/java/com/davidvives/bolsa/` y registrarlo en `MainActivity`
   (`registerPlugin(PlayGamesPlugin.class)` antes de `super.onCreate`).
2. Añadir la dependencia `com.google.android.gms:play-services-games-v2` (última versión) en `android/app/build.gradle`.
3. En `AndroidManifest.xml`, dentro de `<application>`:
   `<meta-data android:name="com.google.android.gms.games.APP_ID" android:value="@string/game_services_project_id"/>`
   y en `strings.xml`: `<string name="game_services_project_id" translatable="false">ID_DEL_PROYECTO</string>`.
4. Publicar una versión de prueba interna en Play Console y probar el inicio de sesión con la cuenta de David.
