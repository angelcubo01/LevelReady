# Desplegar LevelReady en la web

> Escrito para la persona que decide cómo publicar la app. Describe lo que el código
> necesita hoy y qué opciones encajan. Los precios y límites de cada servicio cambian
> con frecuencia: **compruébalos en la web oficial antes de contratar nada**. No los he
> verificado en línea (la búsqueda no estaba disponible al escribir esto).

## Respuesta corta

**Firebase no puede alojar LevelReady tal como está, ni gratis ni de pago en su forma actual.**
La app no es una web estática ni una función sin estado. Necesita:

1. Un **servidor siempre encendido** que ejecute Node.js (Next.js con API propia).
2. Una **base de datos SQLite en disco** que persiste entre peticiones.
3. **Archivos de audio e imagen guardados en disco** (unos 137 MB solo en `public/`).
4. **Trabajos que siguen en segundo plano** (generación de exámenes, corrección, temporizadores).
5. **Conexiones WebSocket largas** para la voz en directo.

Firebase tiene piezas que cubren parte de esto (Firebase App Hosting para Next.js, Cloud Storage,
Firestore), pero **reescribir la base de datos y el almacenamiento** para usarlas es un trabajo grande,
no un despliegue.

Para publicarla **gratis y sin reescribir nada**, la opción más directa es un **VPS gratuito**
(por ejemplo Oracle Cloud Always Free) con Node.js y un dominio. Eso se explica abajo.

## Qué exige el código (comprobado en el repositorio)

| Necesidad | Dónde está en el código | Qué significa en la nube |
| --- | --- | --- |
| Base de datos SQLite local | `lib/db.ts` (`node:sqlite`, `data/b2ready.sqlite`, modo WAL) | Necesita disco persistente en un único servidor. Firestore no es compatible sin reescribir 25 módulos. |
| Archivos en disco | `lib/media.ts` (`data/media/`) | Necesita disco persistente o un almacenamiento de objetos (Cloud Storage) con código nuevo. |
| Cola de generación en memoria | `lib/runs.ts` (`globalThis.b2Queue`) | Requiere un proceso que viva mucho tiempo. Las funciones sin estado la pierden. |
| Temporizadores de examen | `lib/runs.ts` (`setTimeout` para cerrar intentos) | Igual que la cola: el proceso debe seguir vivo. |
| WebSocket con la API de voz | `lib/voice.ts` (`ws`, `wss://api.openai.com/...`) | Las funciones de corta duración no mantienen la conexión. |
| Acceso solo desde `localhost` | `enforceLocal` en `app/api/[...route]/route.ts` | **Bloquea cualquier dominio público.** Hay que cambiar esta regla antes de publicar. |
| Cookies seguras | `secure: request.nextUrl.protocol === 'https:'` | Funciona en HTTPS, pero el acceso local está bloqueado (ver arriba). |
| Claves cifradas | `lib/multiacademy/secrets.ts` (`B2_CREDENTIAL_MASTER_KEY`, DPAPI en Windows) | En un servidor Linux hay que definir la clave maestra como variable de entorno. |
| Memoria para scrypt | `lib/multiacademy/auth.ts` (N = 2¹⁷, unos 128 MB por contraseña) | Un plan con poca RAM puede fallar al iniciar sesión varias personas a la vez. |
| Archivo de datos en el propio proyecto | `data/` dentro de la carpeta del código | **No debe subirse al repositorio.** Ya está en `.gitignore`. |

## Opciones, de más simple a más trabajo

### Opción A: VPS gratuito (recomendada si quieres $0 y sin reescribir)

Oracle Cloud ofrece máquinas virtuales en su plan "Always Free" (comprueba los recursos incluidos
en su web). Con una máquina así:

- Instalas Node.js 24 y clonas el repositorio.
- Ejecutas `npm ci`, `npm run build` y `npm start` detrás de un servidor web con HTTPS
  (Caddy o Nginx, Let's Encrypt).
- Mantienes `data/` en el disco de la máquina y haces copias de seguridad con
  `npm run backup:migration`.
- Un dominio propio cuesta dinero (unos pocos euros al año); sin dominio puedes usar la IP,
  aunque sin HTTPS.

**Cambios de código necesarios** (pequeños):

1. Permitir el dominio público en `enforceLocal` (hoy solo acepta `localhost`), mediante una
   variable de entorno como `B2_PUBLIC_HOST`.
2. Definir `B2_CREDENTIAL_MASTER_KEY` en el servidor (32 bytes en hexadecimal).
3. Las rutas de administración de la plataforma ya requieren cuenta; revisa qué pantallas
   del modo local (sin cuentas) no deben abrirse en internet.

**Coste previsto:** $0 en la máquina, si el plan gratuito del proveedor se mantiene.
Pagarías solo el dominio y el uso de IA (OpenAI), que es lo que ya cuesta hoy.

### Opción B: Firebase App Hosting + servicios de Firebase (posible, con reescritura)

Firebase App Hosting puede ejecutar aplicaciones Next.js con contenedores, lo que cubre el
servidor. Pero:

- **La base de datos SQLite no sirve** en ese entorno: los contenedores no guardan datos entre
  reinicios. Habría que pasar a Firestore o a Cloud SQL, y reescribir `lib/db.ts` y los 25
  módulos que lo usan.
- **Los archivos de audio e imagen** habría que moverlos a Cloud Storage y cambiar
  `lib/media.ts`.
- **La cola y los temporizadores** tendrían que pasar a Cloud Tasks o a una función programada.
- **La voz en directo** necesita una conexión que dure toda la llamada, y el plan gratuito
  de Firebase no garantiza eso sin un servidor dedicado.
- **Facturación:** la mayoría de servicios de Google que necesita esta opción exigen el plan
  Blaze (de pago por uso). El plan Spark (gratuito) tiene límites que no alcanzan para
  App Hosting con base de datos y almacenamiento. Confírmalo en la web de Firebase.

**Estimación:** es un proyecto de reescritura de varias semanas, no un despliegue.

### Opción C: Plataformas con contenedores o VPS de pago bajo

Render, Railway, Fly.io y similares tienen planes pequeños de pago con disco persistente.
Si el plan gratuito no te sirve, pagar unos pocos euros al mes evita la reescritura. Compara
precios y disco incluido antes de decidir.

## Recomendación

1. **Para empezar sin gastar:** Opción A. Es lo que mejor encaja con cómo está hecha la app.
2. **Si quieres Firebase de verdad:** antes de tocar nada, decide si merece la pena la reescritura
   de la base de datos y el almacenamiento. Si sí, empieza por una rama aparte.
3. **Antes de publicar en cualquier sitio:**
   - cambiar `enforceLocal` para aceptar tu dominio;
   - rotar cualquier clave de OpenAI que haya estado en pruebas;
   - hacer una copia de seguridad (`npm run backup:migration`);
   - revisar que `data/` no se sube al repositorio.

## Lo que no he podido comprobar

- Precios, límites y recursos gratuitos actuales de Firebase, Oracle Cloud, Render y Fly.io.
- Si Firebase App Hosting admite conexiones WebSocket de larga duración para la voz en directo.
- El tamaño real de memoria que necesita la app con varios usuarios a la vez.

Verifica esos tres puntos en la documentación oficial antes de decidir.
