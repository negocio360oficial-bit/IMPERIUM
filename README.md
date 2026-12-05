# IMPERIUM

Juego de estrategia medieval multijugador para navegador. Ciudad isométrica en Phaser, interfaz en React y lógica de juego autoritativa en servidor.

- **Jugar:** https://negocio360oficial-bit.github.io/IMPERIUM/ (cuando el workflow de Pages se haya ejecutado en `main`).
- **Arquitectura y seguridad:** [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## Estructura

```
packages/shared   Reglas puras del juego (economía, edificios, protocolo Zod). Las usan cliente y servidor.
apps/server       Lógica autoritativa: Edge Function de Supabase (producción) y servidor Node + WebSocket (desarrollo).
apps/client       React + Phaser (Vite). Se publica en GitHub Pages.
supabase/         Migraciones SQL y la Edge Function `game` (generada desde apps/server/src/edge).
```

## Puesta en marcha

Requisitos: Node 20 o superior.

```bash
npm install
```

**A. Cliente contra Supabase (como en producción).** No necesita servidor propio:

```bash
npm run dev:client
```

Abre http://localhost:5173 y crea una cuenta con usuario y contraseña (sin correo).

**B. Todo en local, sin Supabase.** Usa el servidor Node con sesiones de desarrollo y datos en memoria:

```bash
cd apps/server && AUTH_MODE=dev DEV_SESSION_SECRET=un-secreto-local-de-al-menos-32-caracteres GAME_SPEED=20 npx tsx src/index.ts
```

```bash
cd apps/client && VITE_BACKEND=node VITE_AUTH_MODE=dev npx vite
```

## Comprobaciones

```bash
npm run typecheck
```

```bash
npm test
```

```bash
npm run build
```

Tras cambiar código de `apps/server/src/edge`, `game/rules.ts` o `packages/shared`, regenera la función y despliégala:

```bash
npm run build:edge -w @imperium/server
```

```bash
supabase functions deploy game
```

## Ramas

- `develop`: integración. La CI ejecuta typecheck, tests y build.
- `main`: producción. Cada push publica el cliente en GitHub Pages.

## Créditos

Modelos 3D de edificios y naturaleza: [KayKit Medieval Hexagon Pack](https://kaylousberg.itch.io/kaykit-medieval-hexagon) por Kay Lousberg (CC0). Los sprites se generan con `tools/sprites`.

Personajes de las tropas (caballero, ballestero encapuchado y sus animaciones): [KayKit Adventurers Character Pack](https://kaylousberg.itch.io/kaykit-adventurers) por Kay Lousberg (CC0). Las hojas de sprites se generan con `node tools/sprites/units.mjs`; el caballo de la caballería, la lanza, la catapulta y los barcos son modelos propios hechos con geometría en ese mismo script.

