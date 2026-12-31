# Plan ciclista

Plan diario de bici y gimnasio, conectado a Intervals.icu. Este repositorio no contiene datos personales ni claves.

| | Cloudflare (recomendado) | GitHub Pages |
|---|---|---|
| Precio | Plan gratuito | Gratis con repositorio público |
| Móvil y ordenador comparten datos | Sí | No, cada navegador guarda los suyos |
| Salidas de Intervals | Entran solas al abrir la app | A mano o con `herramientas/` |
| Enviar la semana a Intervals | Un botón | Con `herramientas/` |
| Protegida con contraseña | Sí | No |

## 1. Subirlo a GitHub

1. En github.com, **New repository**. Nombre: `plan-ciclista`. Marca **Private** si vas a usar Cloudflare.
2. **uploading an existing file** y arrastra todo el contenido de esta carpeta, no la carpeta en sí. Después, **Commit changes**.

Con Git:

```
git init -b main
git add .
git commit -m "Plan ciclista"
git remote add origin https://github.com/TU-USUARIO/plan-ciclista.git
git push -u origin main
```

## 2. Publicarlo en Cloudflare

1. En dash.cloudflare.com: **Workers & Pages > Create application > GitHub**. Elige el repositorio.
2. Deja el nombre `plan-ciclista` (tiene que coincidir con `wrangler.jsonc`). Comando de despliegue: `npx wrangler deploy`. Pulsa **Save and Deploy**.
3. En el Worker, **Settings > Variables and Secrets**, añade dos de tipo **Secret**:
   - `APP_PASSWORD`: la contraseña para entrar. Al menos 12 caracteres y que no uses en otro sitio.
   - `INTERVALS_API_KEY`: de intervals.icu > Ajustes > Developer Settings.
4. Abre la dirección `plan-ciclista.TU-SUBDOMINIO.workers.dev`. En el móvil, «Añadir a pantalla de inicio».

La base de datos se crea sola en el primer despliegue. Cada cambio que subas a GitHub se publica automáticamente.

Sin GitHub, desde el ordenador con Node 22 o superior:

```
npm install
npx wrangler login
npx wrangler deploy
npx wrangler secret put APP_PASSWORD
npx wrangler secret put INTERVALS_API_KEY
```

## 3. Traer tus datos de otra instalación

1. En la app **antigua**: **Perfil > Copia de seguridad > Descargar copia**. Hazlo antes de borrar nada.
2. En la **nueva**: **Perfil > Copia de seguridad > Recuperar copia**. Incluye perfil, cambios del plan, carreras, notas y salidas.
3. Comprueba en Plan y en Forma que está todo.

La copia lleva datos de salud: no la subas al repositorio.

Si la instalación antigua estaba en cuentas de otra persona:

- Genera una **API Key nueva** en Intervals y pon solo esa en tu Cloudflare. La antigua deja de servir.
- Usa una `APP_PASSWORD` distinta.
- Pide que borren el Worker antiguo. Al borrarlo se van también los datos que guardaba.

## Opcional: traer rutas de Strava con un enlace

1. En <https://www.strava.com/settings/api> crea una aplicación. En «Authorization Callback Domain» pon la dirección de tu app sin `https://`, por ejemplo `plan-ciclista.tu-usuario.workers.dev`.
2. En Cloudflare, en tu worker, Settings, Variables and Secrets, añade dos secretos: `STRAVA_CLIENT_ID` (Client ID) y `STRAVA_CLIENT_SECRET` (Client Secret).
3. En la app, en Rutas, pulsa «Conectar Strava» y acepta. La conexión se guarda en tu servidor y nunca sale de él.

Sin esto, las rutas se pueden traer igualmente con «Importar GPX, TCX o FIT».

## Opcional: peso automático desde la báscula Withings

1. En <https://developer.withings.com> abre el panel de desarrollador y crea una aplicación «Public API integration». En «Callback URL» pon `https://TU-APP/api/withings/vuelta` (la dirección de tu app).
2. En Cloudflare, en tu worker, añade los secretos `WITHINGS_CLIENT_ID` y `WITHINGS_CLIENT_SECRET`.
3. En la app, en Perfil, pulsa «Conectar Withings». Desde entonces, cada pesada nueva actualiza el peso del perfil.

## Opcional: seguimiento en directo

1. En el móvil instala **Traccar Client**. En la app, en Perfil, Seguimiento en directo, verás la dirección del servidor y el identificador que hay que poner en Traccar Client.
2. Para el correo automático: cuenta gratuita en <https://brevo.com>, verifica tu correo como remitente y crea una clave de API. En Cloudflare añade los secretos `BREVO_API_KEY` y `MAIL_FROM` (tu correo verificado).
3. En Perfil escribe los correos de tus contactos. Cada salida: en Hoy, elige la ruta y pulsa «Empezar seguimiento».

La página pública es `seguir.html#clave`. Solo muestra datos mientras dura el seguimiento y hasta 3 horas después; se cierra sola tras una hora parado.

## Si algo falla

- **El repositorio no sale en Cloudflare:** en github.com/settings/installations, Cloudflare Workers and Pages > Configure, y añade el repositorio.
- **Intervals no acepta la clave (401):** la API Key es larga, de unos 25 caracteres. No es el ID de atleta (`i` y números).
- **«Falta un archivo por actualizar»:** sube juntos `app.js` y `engine.js` a `public`.

## Alternativa: GitHub Pages

**Settings > Pages > Source: GitHub Actions** y después **Actions > GitHub Pages > Run workflow**. Con repositorio privado hace falta un plan de pago de GitHub. Los datos se quedan en el navegador: haz copias de seguridad.

## Seguridad

- Las claves van solo en los secretos de Cloudflare, nunca en el código.
- La sesión dura 90 días. Si cambias `APP_PASSWORD`, se cierran todas.
- Tras 8 intentos fallidos desde una misma IP hay que esperar 15 minutos.
- La app solo cambia en Intervals las sesiones que ella misma ha creado.

## Servicios externos que usa la app

- **Mapa:** teselas de OpenStreetMap.
- **Rutas ajustadas a carreteras y caminos:** servidor público de BRouter (brouter.de), con datos de OpenStreetMap.
- **Buscador de lugares:** Nominatim, de OpenStreetMap.
- **Altitud de las rutas dibujadas:** Open-Meteo (modelo Copernicus de 90 m).
- **Previsión del tiempo:** Open-Meteo, para la localidad que elijas en Hoy (Badajoz si no eliges otra). Se guarda una hora en la caché de Cloudflare.
- **Rutas de Strava:** API oficial de Strava, solo si la conectas. Se usa para leer la ruta cuyo enlace pegas.
- **Peso:** API de Withings, solo si la conectas. Solo se lee el peso.
- **Correo del seguimiento en directo:** Brevo, solo si lo activas.
- **Vídeos del gimnasio:** búsquedas en YouTube, o el enlace que pegues en cada ejercicio. Se abren en otra pestaña.

Son gratuitos para uso personal. El servidor de la app hace de intermediario, así que no ven tu contraseña ni tus datos, solo los puntos de la ruta que dibujas y la localidad del tiempo.

## Desarrollo

```
cp dev.vars.ejemplo .dev.vars
npm run dev
npm test
```

- `public/engine.js`: plan, sesiones, carga y archivos FIT/ZWO
- `public/app.js`: pantallas
- `src/worker.js`: contraseña, datos y conexión con Intervals
- `public/vendor/leaflet`: librería del mapa (Leaflet 1.9.4, licencia BSD). El mapa usa OpenStreetMap.
