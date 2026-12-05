# IMPERIUM · Arquitectura

## Visión general

```
Navegador (GitHub Pages)                    Supabase
┌────────────────────────────┐   HTTPS + JWT   ┌──────────────────────────────────────┐
│ React (HUD, paneles)       │ ──────────────▶ │ Edge Function `game` (autoritativa)  │
│ Phaser (ciudad isométrica) │                 │  · valida con Zod                    │
│ zustand (estado espejo)    │ ◀────────────── │  · aplica reglas de @imperium/shared │
│                            │   estado nuevo  │  · escribe con service_role (RPC SQL)│
│                            │                 ├──────────────────────────────────────┤
│                            │ ◀── Realtime ── │ PostgreSQL (RLS) · Auth · Realtime   │
└────────────────────────────┘   (chat)        └──────────────────────────────────────┘
```

El cliente **nunca escribe** en la base de datos. Solo puede:
1. Leer sus propios datos y el chat (políticas RLS de lectura).
2. Pedir acciones a la Edge Function: `bootstrap`, `sync`, `upgrade`, `chat` y `register` (la única sin sesión).

**Cuentas:** usuario + contraseña, sin correo. La Edge Function crea la cuenta de Supabase Auth ya confirmada con un correo interno (`<usuario>@jugadores.imperium.game`, nunca recibe correos) y el cliente inicia sesión con él. Límite: 5 registros por IP cada 10 minutos. Sin correo no hay recuperación de contraseña.

Supabase no es "el motor del juego": la simulación (producción, colas de obra, validaciones, XP) está en `apps/server/src/game/rules.ts` y `packages/shared`. Supabase aporta autenticación, persistencia transaccional y difusión del chat. Hay dos hosts de esas mismas reglas:

| Host | Uso | Transporte |
|---|---|---|
| Edge Function `game` (Deno) | Producción | HTTP (`supabase.functions.invoke`) + Realtime |
| Servidor Node (`apps/server`) | Desarrollo y futuros sistemas en tiempo real (marchas, combate) | WebSocket |

El cliente elige con `VITE_BACKEND=supabase|node` (`src/net/gameClient.ts`).

## Modelo económico (sin ticks en base de datos)

- Los recursos se guardan como valor + marca de tiempo (`resources_at`). En cada acción el servidor *liquida* la producción transcurrida (`settleResources`), con el tope de almacén.
- Producción en dos partes: el castillo aporta una renta pequeña que entra sola (`passiveRates`); la granja, el aserradero, la cantera, la mina y el ayuntamiento acumulan en el propio edificio (`collected_at` + `banked` en `city_buildings`) hasta 4 horas de producción y hay que **recolectar** con un clic. El servidor calcula lo acumulado (`pendingHarvest`), lo limita por almacén (lo que no cabe se queda en el edificio) y lo registra en el ledger con motivo `collect`. Antes de subir de nivel se guarda lo acumulado al ritmo antiguo (`bankHarvest`), así no se puede cobrar retroactivamente al ritmo nuevo.
- Misiones de inicio (`packages/shared/src/quests.ts`): 14 objetivos en orden (niveles de edificio, 10 lanceros, una investigación). El servidor comprueba el objetivo (`questProgress`) y entrega la recompensa (recursos, XP y gemas). El id se añade a `players.quests_claimed` dentro de la misma transacción que la recompensa; si ya estaba, la función SQL aborta todo (sin recompensas duplicadas aunque lleguen dos peticiones a la vez).
- Las obras guardan `started_at` y `ends_at`. `completeDue` las cierra cuando vencen, en cualquier petición, aunque el jugador estuviera desconectado.
- **Investigación** (`packages/shared/src/research.ts`): 11 tecnologías con 10 niveles, sin superar el nivel de la Academia; una a la vez (`cities.research_job`). Efectos: +6 %/nivel de producción recolectable (5 tecnologías), −3 %/nivel de tiempo de obra (Arquitectura), −4 % de tiempo de entrenamiento, +4 % de ataque y de defensa de tropas, +6 % de defensa de muralla y torre, −4 % de consumo de comida. Al completar una tecnología de producción se guarda lo acumulado al ritmo antiguo, igual que al subir un edificio.
- **Ejército** (`packages/shared/src/military.ts`): lanceros, arqueros (Cuartel 3) y caballeros (Cuartel 5 + Herrería 1). Tandas de hasta 20 + 10·nivel del Cuartel, cola de 2 tandas que se ejecutan una tras otra (`cities.training`). Cada tropa consume comida por hora: se resta de la renta del castillo y, si queda en negativo, la comida baja hasta 0 sin pasar de ahí. Todavía no hay deserción por hambre.
- **Defensa** (`cityDefense`): muralla 250·N^1,25 y torre 180·N^1,2 (con Fortificación) más la defensa de las tropas en casa (con Armaduras). Es un valor calculado por el servidor; el combate que lo usará llega en la Fase 3.
- `completeDue` cierra en orden cronológico obras, investigación y tandas vencidas, liquidando recursos en cada instante (la comida consumida depende de cuántas tropas había en cada momento).
- El cliente interpola los números en pantalla solo como efecto visual. El valor real siempre lo da el servidor.

## Seguridad

| Amenaza | Defensa |
|---|---|
| Modificar recursos desde el navegador | Inserción y actualización revocadas a `anon` y `authenticated`. RLS en todas las tablas. Solo `service_role` (dentro de la Edge Function) ejecuta `imperium_commit_city`. |
| Claves privadas expuestas | El cliente usa solo la clave **publicable**. La `service_role` vive en los secretos de la Edge Function. El workflow de Pages solo inyecta variables públicas. |
| Duplicar recompensas o acciones (doble clic, reintentos) | Cada acción lleva un `reqId` (UUID). `resource_ledger` tiene `unique(player_id, request_id)` y el servidor comprueba `hasRequest` antes de aplicar. Un reintento devuelve el estado actual sin volver a cobrar. |
| Carreras entre peticiones simultáneas | Concurrencia optimista: `cities.version`. Si cambió, se reintenta con el estado nuevo. |
| Tiempos de obra manipulados | El tiempo se calcula en el servidor (`buildTimeSec`, `researchTimeSec`, `trainTimeSec`). El cliente no envía duraciones ni niveles; para entrenar solo envía tipo y cantidad (1–1000, validada además contra el límite del Cuartel). |
| Requisitos o colas saltados | `checkUpgrade` se valida en el servidor: requisitos, nivel máximo, cuadrillas y recursos. |
| Auditoría | `resource_ledger` registra cada cambio con su delta y el saldo resultante. |
| Entradas maliciosas | Zod en cada petición, límite de 4 KB por cuerpo, nombres validados, chat sin caracteres de control ni bidi, límite de 5 mensajes cada 15 s, React escapa el HTML. |
| Orígenes no autorizados | Lista de orígenes CORS permitidos en la Edge Function y en el servidor Node. JWT obligatorio (`verify_jwt`). |

## Base de datos (`supabase/migrations`)

`kingdoms`, `alliances`, `players` (enlazado con `auth.users`), `cities` (con `version`; investigación, tropas y cola de entrenamiento en columnas jsonb escritas solo por `imperium_commit_city` vía `p_military`), `city_buildings`, `resource_ledger`, `game_events`, `chat_messages` (publicada en Realtime), `npc_camps` (48 campamentos generados de forma determinista por `apps/server/src/world/camps.ts`), `marches` y `battle_reports`. Estas tres últimas tienen RLS sin políticas: el navegador no puede leerlas ni escribirlas; solo `imperium_commit_city` (service_role) las modifica vía `p_effects`, en la misma transacción que la ciudad afectada.

## Mapa, marchas y combate (Fase 3)

- Mapa de 64×64 casillas. La ciudad de cada jugador está en la casilla de su reino; los campamentos de bandidos (nivel 1–10) están en tierra firme.
- **Marchas** (`apps/server/src/game/war.ts`): máximo 2 fuera a la vez. Tiempo = minutos por casilla de la tropa más lenta × distancia ÷ velocidad del juego (mínimo 10 s); la vuelta dura lo mismo. Las tropas que salen se restan de la ciudad, no defienden y no consumen comida hasta que vuelven.
- **Resolución perezosa:** cada petición de un jugador resuelve primero sus marchas vencidas (propias y las que llegan a su ciudad) en orden cronológico. Cada cambio de estado (`outbound → returning → done`) va protegido por el estado anterior dentro de la transacción: una batalla o un botín no se pueden aplicar dos veces aunque lleguen peticiones simultáneas. La batalla usa la defensa que tiene la ciudad en el momento en que se resuelve.
- **Combate por rondas (asedios)** (`packages/shared/src/siege.ts`): la batalla empieza cuando llega el primer atacante y dura rondas de 30 s de juego (mínimo 4 s reales). Cada ronda, cada bando pierde `min(50 %, 20 % × fuerza enemiga / fuerza propia)`. Un asedio a una ciudad tiene etapas: 1) **asalto a la muralla**: el 80 % del daño de los atacantes va a la muralla y la torre y solo el 20 % a las tropas de dentro; 2) **brecha** (`breachRound`) cuando a la muralla le queda ≤ 35 %, y desde entonces deja de contar; 3) **combate dentro**: todo el daño va a las tropas. La defensa solo se rinde tras la brecha, cuando sus tropas caen por debajo del 15 % de su máximo; el atacante, cuando cae por debajo del 15 % del suyo. Al agotar las rondas (10; un ejército que se une tarde añade hasta 3, máximo 18) resiste el defensor. El cliente representa las etapas con catapultas, escalas y ariete, el derrumbe de la puerta, la lucha en las calles y, si gana el atacante, la caída del castillo; con música de batalla y efectos de sonido sintetizados. La simulación es determinista y causal: el servidor la calcula hasta "ahora" para mostrarla en vivo (`map.sieges`) y la cierra de forma perezosa al terminar. Varios atacantes contra el mismo objetivo combaten juntos; el botín se reparte por capacidad de carga y hay un único informe por batalla, visible para todos los participantes (`battle_reports.participants`).
- **Refuerzos** (`mission = 'support'`): solo a la ciudad de otro jugador. Esperan 30 min de juego; si en ese tiempo empieza una batalla, combaten del lado del defensor, y después vuelven. Mientras una ciudad está asediada no puede sacar tropas (`UNDER_SIEGE`).
- **Aceleradores:** `speedup` (½ tiempo o inmediato) a una marcha propia en camino o volviendo; cuestan 1 gema por minuto de juego ahorrado (mínimo 1). El cobro es atómico con el cambio de horario (`gems + delta >= 0` en la transacción) y queda en el registro (`speedup`). No se pueden acelerar emboscadas ni ejércitos que ya llegaron.
- **Botín:** campamento = botín fijo según nivel; queda saqueado 30 min de juego. Ciudad = 25 % de lo que excede la protección del Almacén (1.000 + 600 × nivel), sin caballos. En ambos casos limitado por la capacidad de carga. Al volver, el botín entra hasta llenar el Almacén.
- **Protección de principiante:** no se puede atacar una ciudad con Castillo por debajo de nivel 5.
- Registro: `march_start`, `march_return` y `raid_loss` en `resource_ledger`; cada batalla genera un informe para atacante y defensor.
- **Emboscadas:** se puede atacar a un ejército en camino (`targetKind = 'march'`). El servidor calcula con `findIntercept` el primer punto de su ruta al que llegan tus tropas antes de que alcance su destino (margen de 3 s); si no llegas, rechaza la orden (`TOO_LATE`). Al llegar, el combate es en campo abierto (sin muralla ni torre). Si el objetivo ya cambió de fase (llegó, volvió o murió) la emboscada se pierde y tus tropas regresan (`missed`). La protección de principiante también protege a los ejércitos de ese jugador.
- **Resolución del mundo:** al pedir el mapa, el servidor resuelve también las marchas vencidas de hasta 3 jugadores más (`settleWorld`), con las mismas transacciones protegidas: el resultado es idéntico lo pida quien lo pida.
- **Tropas** (`packages/shared/src/military.ts`): lancero, espadachín, arquero y caballero se entrenan en el Cuartel; la catapulta en el **Taller de asedio** (daño extra a muralla y torre: `siege`); el barco de transporte (40 plazas) y la galera de guerra (10 plazas, combate) en el **Puerto**. Cada edificio tiene su propia cola (2 tandas) y su máximo por tanda.
- **Herramientas de asedio** (`packages/shared/src/tools.ts`): se fabrican en el Taller (cola de 2, máximo 50 guardadas de cada una). Las de ataque (escaleras +4 % y arietes +6 % de daño a la muralla, manteletes −3 % de bajas antes de la brecha) viajan con la marcha, se descuentan al salir y se gastan en la batalla (máximo por batalla). Las de defensa (estacas +5 % de aguante de muralla, aceite +4 % de bajas al atacante antes de la brecha, flechas incendiarias +3 %) se usan solas cuando atacan la ciudad y se descuentan en la misma transacción del defensor. Todo lo valida y calcula el servidor.
- **Aldeas** (`packages/shared/src/villages.ts`, tabla `villages`): 20 en tierra y 4 en islas, nivel 1–10, con milicia y empalizada fijas por nivel. Quien gana la batalla se queda la aldea si tiene hueco (1 + 1 cada 5 niveles de Castillo, máximo 6) y le roba el tributo acumulado al dueño anterior. El tributo se acumula hasta 8 h de juego y se cobra con `collectVillages`; el cambio de dueño y el cobro van protegidos en `imperium_commit_city` por el dueño/fecha de cobro esperados (no se puede cobrar ni conquistar dos veces). Registro `village_tribute`.
- **Islas y marina:** las aldeas de las islas solo se alcanzan con barcos y con plazas suficientes (`NEED_SHIPS`); los barcos solo pueden navegar a las islas (`SHIPS_AT_SEA`) y por mar manda la velocidad de los barcos.
- Limitaciones actuales: no hay espionaje (la defensa de otra ciudad es desconocida), atacar ciudades no da XP, no hay cancelación de marchas. El mapa publica el aspecto de los edificios de cada ciudad por tramos (0–3) para dibujar el asedio en el castillo real; los niveles exactos y las tropas siguen siendo secretos.

## Cliente

- `game/city/CityScene.ts`: ciudad generada por código (terreno, murallas, río, cascada, bosques, aldeanos, tropas). Cada edificio es una entidad independiente: se puede seleccionar con precisión de píxel, tiene rótulo con nivel, andamios durante la obra y su aspecto cambia por tramos de nivel.
- `game/art/sprites.ts` + `public/sprites/`: edificios, murallas, casas, árboles y montañas son sprites isométricos renderizados a partir de los modelos 3D de **KayKit Medieval Hexagon Pack** de Kay Lousberg (www.kaylousberg.com), licencia CC0 (`public/sprites/LICENSE-KayKit.txt`). Las composiciones (qué modelos forman cada edificio y nivel) son propias.
- `tools/sprites/`: generador reproducible. `cd tools/sprites && npm install && npm run build` descarga el pack, renderiza cada composición con three.js en Chromium sin pantalla (misma proyección 2:1 que la escena) y escribe los WebP y `game/art/sprites.json` (anclas). Edita `sprites.config.mjs` para cambiar escalas, piezas o el color del reino.
- `game/art/props.ts`, `labels.ts`: habitantes, efectos y rótulos dibujados con Canvas 2D.
- `ui/hud/*`: perfil, recursos, menú lateral, eventos, barra de acciones, chat y minimapa.
- `ui/panels/MilitaryPanels.tsx`: Academia (tecnologías, costes, requisitos, progreso) y Cuartel (entrenar con cantidad, cola, consumo, desglose de defensa). Se abren desde el menú lateral, la barra inferior y la ficha del edificio.
- `ui/panels/*`: ficha del edificio con mejora real, listas Construir y Mejorar, eventos, ajustes, notificaciones y detalle de recursos.
- `game/city/effects.ts`: burbujas de recolección (aparecen al 5 % de la capacidad, doradas cuando están llenas), texto flotante y partículas al recolectar, ciclo de día y noche (12 minutos, solo visual, desactivable en Ajustes) con luces en torres y casas.
- `audio/audio.ts`: efectos y música ambiental generados con Web Audio (sin archivos de terceros). Se activan tras el primer clic y se configuran en Ajustes.
- `ui/hud/QuestTracker.tsx`, `ui/hud/Tutorial.tsx`, `ui/panels/ProgressPanels.tsx`: misión actual, botón «Recolectar todo», guía de bienvenida, lista de misiones y perfil (con cambio de contraseña: se verifica la actual con Supabase Auth antes de cambiarla).
- `game/world/WorldScene.ts`, `terrain.ts`, `troopArt.ts`: mapa del mundo isométrico en Phaser. El terreno (relieve por ruido, reinos, ríos, caminos, costa) se hornea una vez en un canvas; castillos y campamentos usan los sprites KayKit; los ejércitos son personajes 3D renderizados a sprites (`tools/sprites/units.mjs`: lancero con lanza propia, espadachín, ballestero, caballero a caballo, catapulta, barcos) teñidos del color de su dueño, con animaciones de andar, atacar, caer y celebrar; las carretas de botín y estandartes se dibujan por código. Las aldeas y las islas aparecen en el mapa. Efectos: fuego en ciudades saqueadas y combates recientes, chispas, polvo, flechas, escudo de protección. Zoom con rueda, pellizco o botones; arrastrar para moverse; los ejércitos se pueden seleccionar.
- `game/battle/BattleScene.ts`, `place.ts`, `ui/world/PlaceViewer.tsx`: «Entrar» a un castillo, campamento, ejército o batalla. Es una recreación visual: los ejércitos aparecen 40 s antes de su llegada real, combaten hasta que el servidor resuelve y entonces se muestra el resultado real y la proporción de bajas (exacta si tienes el informe, redondeada a décimas si no). Hay repetición de combates recientes.
- `ui/world/WorldMap.tsx`, `MarchList.tsx`, `ui/panels/WarPanels.tsx`: ficha del objetivo (atacar, emboscar, entrar, seguir), marchas en curso, panel de ataque con previsión e informes de batalla. Se recargan solos tras cada batalla o regreso.
- `game/bridge.ts`: canal tipado entre React y Phaser.

## Qué funciona y qué es demostración

**Real (validado en el servidor y persistido):** registro e inicio de sesión con usuario y contraseña, creación del reino, producción y almacén, recolección de producción, misiones de inicio con recompensa única, investigación en la Academia, entrenamiento de tropas con consumo de comida, defensa de la ciudad (como valor), cambio de contraseña, construcción y mejora de los 15 edificios (incluidos Taller de asedio y Puerto), catapultas, barcos, herramientas de asedio, aldeas e islas conquistables con tributo con requisitos, costes, tiempos y cola de obra (2 cuadrillas con VIP 3 o más), XP y nivel del señor, poder, chat de mundo en tiempo real, mapa del mundo con campamentos y ciudades reales, marchas, combate contra campamentos y contra otros jugadores (con protección de principiante), saqueo e informes de batalla.

**Demostración o informativo:**
- Perfil inicial: por defecto `fresh` (castillo nivel 1, 2.500 de cada recurso y 200 gemas). Con `STARTER_PROFILE=demo` se crea una ciudad desarrollada para enseñarla.
- Gemas: se ganan con misiones, pero aún no tienen uso.
- Eventos: los publica el servidor y se marcan como vista previa, sin recompensas.
- Chat de alianza: funciona si el jugador pertenece a una alianza, pero todavía no se pueden crear alianzas.
- Módulos Alianza, Comercio, Inventario, Tienda y Mensajes: pantallas "en desarrollo" con la hoja de ruta. No muestran datos falsos.

## Próximas etapas

1. Alianzas: crear, unirse, rangos, ayuda mutua y refuerzos.
2. Espionaje y cancelación de marchas.
3. Comercio en el Mercado.
4. Mensajería privada.
