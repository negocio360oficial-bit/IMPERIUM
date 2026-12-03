-- ════════════════════════════════════════════════════════════════════════
-- IMPERIUM · Esquema base (etapa 1)
--
-- Principios:
--  * El servidor de juego es la autoridad. Escribe con la clave secreta
--    (rol service_role) a través de funciones transaccionales.
--  * Los clientes (anon / authenticated) NO pueden escribir en ninguna tabla.
--    RLS activado en todas; solo hay políticas de LECTURA de datos propios
--    o públicos del mundo.
-- ════════════════════════════════════════════════════════════════════════

-- ── Reinos (jugadores y bots) ───────────────────────────────────────────
create table public.kingdoms (
  id          uuid primary key default gen_random_uuid(),
  name        text not null unique check (char_length(name) between 3 and 40),
  kind        text not null check (kind in ('player','neutral','bandits','feudal_lord','merchants','neutral_army')),
  color       text not null check (color ~ '^#[0-9a-fA-F]{6}$'),
  map_x       real not null check (map_x between 0 and 1),
  map_y       real not null check (map_y between 0 and 1),
  power       bigint not null default 0 check (power >= 0),
  owner_id    uuid,
  created_at  timestamptz not null default now()
);

-- ── Alianzas ────────────────────────────────────────────────────────────
create table public.alliances (
  id          uuid primary key default gen_random_uuid(),
  name        text not null unique check (char_length(name) between 3 and 32),
  tag         text not null unique check (tag ~ '^[A-Z0-9]{2,5}$'),
  created_at  timestamptz not null default now()
);

-- ── Jugadores (1:1 con auth.users) ──────────────────────────────────────
create table public.players (
  id            uuid primary key references auth.users(id) on delete cascade,
  display_name  text not null check (char_length(display_name) between 3 and 24),
  title         text not null default 'Lord' check (char_length(title) <= 24),
  xp            bigint not null default 0 check (xp >= 0),
  vip_level     smallint not null default 0 check (vip_level between 0 and 15),
  gems          bigint not null default 0 check (gems >= 0),
  kingdom_id    uuid references public.kingdoms(id) on delete set null,
  alliance_id   uuid references public.alliances(id) on delete set null,
  alliance_role text check (alliance_role in ('leader','officer','member')),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create unique index players_display_name_ci on public.players (lower(display_name));
create index players_alliance_idx on public.players (alliance_id);
create index players_kingdom_idx on public.players (kingdom_id);

alter table public.kingdoms
  add constraint kingdoms_owner_fk foreign key (owner_id) references public.players(id) on delete set null;
create index kingdoms_owner_idx on public.kingdoms (owner_id);

-- ── Ciudades ────────────────────────────────────────────────────────────
create table public.cities (
  id            uuid primary key default gen_random_uuid(),
  player_id     uuid not null unique references public.players(id) on delete cascade,
  name          text not null check (char_length(name) between 3 and 48),
  wood          bigint not null default 0 check (wood >= 0),
  stone         bigint not null default 0 check (stone >= 0),
  food          bigint not null default 0 check (food >= 0),
  iron          bigint not null default 0 check (iron >= 0),
  gold          bigint not null default 0 check (gold >= 0),
  horses        bigint not null default 0 check (horses >= 0),
  resources_at  timestamptz not null default now(),
  version       integer not null default 1,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create table public.city_buildings (
  city_id                  uuid not null references public.cities(id) on delete cascade,
  building_type            text not null check (building_type in (
    'castle','town_hall','farm','sawmill','quarry','iron_mine','warehouse',
    'barracks','smithy','academy','market','wall','watchtower')),
  level                    smallint not null default 0 check (level between 0 and 30),
  target_level             smallint,
  construction_started_at  timestamptz,
  construction_ends_at     timestamptz,
  primary key (city_id, building_type),
  constraint construction_consistent check (
    (target_level is null and construction_started_at is null and construction_ends_at is null)
    or (target_level = level + 1 and construction_ends_at > construction_started_at)
  )
);

-- ── Registro económico (auditoría + idempotencia) ───────────────────────
create table public.resource_ledger (
  id             bigint generated always as identity primary key,
  player_id      uuid not null references public.players(id) on delete cascade,
  city_id        uuid references public.cities(id) on delete cascade,
  request_id     uuid,
  reason         text not null check (reason in ('starter_grant','construction_start','construction_complete')),
  delta          jsonb not null,
  balance_after  jsonb not null,
  created_at     timestamptz not null default now(),
  constraint ledger_request_unique unique (player_id, request_id)
);
create index resource_ledger_player_idx on public.resource_ledger (player_id, created_at desc);
create index resource_ledger_city_idx on public.resource_ledger (city_id);

-- ── Eventos de temporada ────────────────────────────────────────────────
create table public.game_events (
  id            uuid primary key default gen_random_uuid(),
  kind          text not null check (kind in ('invasion','season','pass','tournament','special')),
  title         text not null,
  subtitle      text not null default '',
  starts_at     timestamptz not null,
  ends_at       timestamptz not null,
  preview       boolean not null default true,
  max_progress  integer check (max_progress > 0),
  config        jsonb not null default '{}'::jsonb,
  created_at    timestamptz not null default now(),
  check (ends_at > starts_at)
);
create index game_events_active_idx on public.game_events (ends_at, starts_at);

-- ── Chat ────────────────────────────────────────────────────────────────
create table public.chat_messages (
  id           bigint generated always as identity primary key,
  channel      text not null check (channel in ('world','alliance','system')),
  alliance_id  uuid references public.alliances(id) on delete cascade,
  sender_id    uuid references public.players(id) on delete set null,
  sender_name  text not null,
  sender_kind  text not null check (sender_kind in ('player','npc','system')),
  body         text not null check (char_length(body) between 1 and 240),
  created_at   timestamptz not null default now(),
  check ((channel = 'alliance') = (alliance_id is not null))
);
create index chat_messages_channel_idx on public.chat_messages (channel, alliance_id, created_at desc);
create index chat_messages_sender_idx on public.chat_messages (sender_id);

-- ════════════════════════════════════════════════════════════════════════
-- Seguridad: RLS + sin escrituras desde clientes
-- ════════════════════════════════════════════════════════════════════════
alter table public.kingdoms        enable row level security;
alter table public.alliances       enable row level security;
alter table public.players         enable row level security;
alter table public.cities          enable row level security;
alter table public.city_buildings  enable row level security;
alter table public.resource_ledger enable row level security;
alter table public.game_events     enable row level security;
alter table public.chat_messages   enable row level security;

revoke insert, update, delete, truncate on all tables in schema public from anon, authenticated;

create policy "kingdoms legibles por jugadores" on public.kingdoms
  for select to authenticated using (true);
create policy "alianzas legibles por jugadores" on public.alliances
  for select to authenticated using (true);
create policy "eventos legibles por jugadores" on public.game_events
  for select to authenticated using (true);
create policy "perfil propio" on public.players
  for select to authenticated using ((select auth.uid()) = id);
create policy "ciudad propia" on public.cities
  for select to authenticated using ((select auth.uid()) = player_id);
create policy "edificios propios" on public.city_buildings
  for select to authenticated using (
    exists (select 1 from public.cities c where c.id = city_id and c.player_id = (select auth.uid()))
  );
create policy "registro propio" on public.resource_ledger
  for select to authenticated using ((select auth.uid()) = player_id);
-- chat_messages: sin políticas → solo el servidor lee/escribe.

-- ════════════════════════════════════════════════════════════════════════
-- Funciones transaccionales (solo service_role)
-- ════════════════════════════════════════════════════════════════════════

-- Crea jugador + reino + ciudad + edificios en una única transacción.
create or replace function public.imperium_create_player(
  p_player jsonb, p_kingdom jsonb, p_city jsonb, p_buildings jsonb
) returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_kingdom uuid;
  v_city uuid;
  b jsonb;
begin
  insert into public.kingdoms (name, kind, color, map_x, map_y, power)
  values (p_kingdom->>'name', p_kingdom->>'kind', p_kingdom->>'color',
          (p_kingdom->>'map_x')::real, (p_kingdom->>'map_y')::real, (p_kingdom->>'power')::bigint)
  returning id into v_kingdom;

  insert into public.players (id, display_name, title, xp, vip_level, gems, kingdom_id)
  values ((p_player->>'id')::uuid, p_player->>'display_name', p_player->>'title',
          (p_player->>'xp')::bigint, (p_player->>'vip_level')::smallint, (p_player->>'gems')::bigint, v_kingdom);

  update public.kingdoms set owner_id = (p_player->>'id')::uuid where id = v_kingdom;

  insert into public.cities (player_id, name, wood, stone, food, iron, gold, horses, resources_at)
  values ((p_player->>'id')::uuid, p_city->>'name',
          (p_city->'resources'->>'wood')::bigint, (p_city->'resources'->>'stone')::bigint,
          (p_city->'resources'->>'food')::bigint, (p_city->'resources'->>'iron')::bigint,
          (p_city->'resources'->>'gold')::bigint, (p_city->'resources'->>'horses')::bigint,
          (p_city->>'resources_at')::timestamptz)
  returning id into v_city;

  for b in select * from jsonb_array_elements(p_buildings) loop
    insert into public.city_buildings (city_id, building_type, level)
    values (v_city, b->>'type', (b->>'level')::smallint);
  end loop;

  insert into public.resource_ledger (player_id, city_id, reason, delta, balance_after)
  values ((p_player->>'id')::uuid, v_city, 'starter_grant', p_city->'resources', p_city->'resources');

  return v_city;
end;
$$;

-- Confirma el nuevo estado de una ciudad con control de versión optimista.
-- Lanza 'version_conflict' si otro proceso la modificó; una request_id
-- repetida viola ledger_request_unique (23505) y revierte toda la operación.
create or replace function public.imperium_commit_city(
  p_city_id uuid,
  p_expected_version integer,
  p_resources jsonb,
  p_resources_at timestamptz,
  p_buildings jsonb,
  p_ledger jsonb,
  p_xp_delta bigint default 0
) returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_player uuid;
  v_version integer;
  b jsonb;
  l jsonb;
begin
  update public.cities set
    wood = (p_resources->>'wood')::bigint,
    stone = (p_resources->>'stone')::bigint,
    food = (p_resources->>'food')::bigint,
    iron = (p_resources->>'iron')::bigint,
    gold = (p_resources->>'gold')::bigint,
    horses = (p_resources->>'horses')::bigint,
    resources_at = p_resources_at,
    version = version + 1,
    updated_at = now()
  where id = p_city_id and version = p_expected_version
  returning player_id, version into v_player, v_version;

  if not found then
    raise exception 'version_conflict' using errcode = 'P0001';
  end if;

  for b in select * from jsonb_array_elements(p_buildings) loop
    insert into public.city_buildings
      (city_id, building_type, level, target_level, construction_started_at, construction_ends_at)
    values
      (p_city_id, b->>'type', (b->>'level')::smallint, (b->>'targetLevel')::smallint,
       (b->>'startedAt')::timestamptz, (b->>'endsAt')::timestamptz)
    on conflict (city_id, building_type) do update set
      level = excluded.level,
      target_level = excluded.target_level,
      construction_started_at = excluded.construction_started_at,
      construction_ends_at = excluded.construction_ends_at;
  end loop;

  for l in select * from jsonb_array_elements(p_ledger) loop
    insert into public.resource_ledger (player_id, city_id, request_id, reason, delta, balance_after)
    values (v_player, p_city_id, nullif(l->>'requestId', '')::uuid, l->>'reason', l->'delta', l->'balanceAfter');
  end loop;

  if p_xp_delta <> 0 then
    update public.players set xp = xp + p_xp_delta, updated_at = now() where id = v_player;
  end if;

  return v_version;
end;
$$;

revoke all on function public.imperium_create_player(jsonb, jsonb, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.imperium_commit_city(uuid, integer, jsonb, timestamptz, jsonb, jsonb, bigint) from public, anon, authenticated;
grant execute on function public.imperium_create_player(jsonb, jsonb, jsonb, jsonb) to service_role;
grant execute on function public.imperium_commit_city(uuid, integer, jsonb, timestamptz, jsonb, jsonb, bigint) to service_role;
