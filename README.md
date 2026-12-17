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

## Desarrollo

```
cp dev.vars.ejemplo .dev.vars
npm run dev
npm test
```

- `public/engine.js`: plan, sesiones, carga y archivos FIT/ZWO
- `public/app.js`: pantallas
- `src/worker.js`: contraseña, datos y conexión con Intervals
