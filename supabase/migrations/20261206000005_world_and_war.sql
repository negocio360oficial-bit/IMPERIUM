-- ════════════════════════════════════════════════════════════════════════
-- Fase 3: mapa del mundo, marchas y combate.
-- Las marchas, informes y campamentos solo los escribe la función de commit
-- (service_role), en la misma transacción que la ciudad afectada.
-- ════════════════════════════════════════════════════════════════════════

create table public.npc_camps (
  id              uuid primary key,
  name            text not null,
  level           smallint not null check (level between 1 and 10),
  x               smallint not null check (x between 0 and 63),
  y               smallint not null check (y between 0 and 63),
  defeated_until  timestamptz
);

create table public.marches (
  id                uuid primary key,
  player_id         uuid not null references public.players(id) on delete cascade,
  city_id           uuid not null references public.cities(id) on delete cascade,
  attacker_name     text not null,
  target_kind       text not null check (target_kind in ('camp','city')),
  target_id         uuid not null,
  target_player_id  uuid references public.players(id) on delete cascade,
  target_name       text not null,
  target_x          smallint not null,
  target_y          smallint not null,
  troops            jsonb not null check (jsonb_typeof(troops) = 'object'),
  loot              jsonb not null default '{}'::jsonb check (jsonb_typeof(loot) = 'object'),
  state             text not null check (state in ('outbound','returning','done')),
  depart_at         timestamptz not null,
  arrive_at         timestamptz not null,
  return_at         timestamptz not null,
  created_at        timestamptz not null default now(),
  check (arrive_at >= depart_at and return_at >= arrive_at)
);
create index marches_player_active_idx on public.marches (player_id) where state <> 'done';
create index marches_target_active_idx on public.marches (target_player_id) where state = 'outbound';

create table public.battle_reports (
  id           uuid primary key,
  march_id     uuid not null references public.marches(id) on delete cascade,
  attacker_id  uuid not null references public.players(id) on delete cascade,
  defender_id  uuid references public.players(id) on delete cascade,
  at           timestamptz not null,
  data         jsonb not null check (jsonb_typeof(data) = 'object'),
  created_at   timestamptz not null default now()
);
create index battle_reports_attacker_idx on public.battle_reports (attacker_id, at desc);
create index battle_reports_defender_idx on public.battle_reports (defender_id, at desc);

-- Sin políticas: el navegador no lee ni escribe estas tablas; todo pasa por la Edge Function.
alter table public.npc_camps      enable row level security;
alter table public.marches        enable row level security;
alter table public.battle_reports enable row level security;
revoke all on public.npc_camps, public.marches, public.battle_reports from anon, authenticated;

alter table public.resource_ledger drop constraint resource_ledger_reason_check;
alter table public.resource_ledger add constraint resource_ledger_reason_check
  check (reason in ('starter_grant','construction_start','construction_complete','collect','quest_reward',
                    'research_start','research_complete','train_start','train_complete',
                    'march_start','march_return','raid_loss'));

drop function public.imperium_commit_city(uuid, integer, jsonb, timestamptz, jsonb, jsonb, bigint, bigint, text, jsonb);

-- p_effects (opcional): marchInsert, marchTransition (protegida por estado),
-- reports y campDefeat (protegido por defeated_until). Cualquier condición
-- incumplida aborta toda la transacción con 'version_conflict'.
create function public.imperium_commit_city(
  p_city_id uuid,
  p_expected_version integer,
  p_resources jsonb,
  p_resources_at timestamptz,
  p_buildings jsonb,
  p_ledger jsonb,
  p_xp_delta bigint default 0,
  p_gems_delta bigint default 0,
  p_quest text default null,
  p_military jsonb default null,
  p_effects jsonb default null
) returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_player uuid;
  v_version integer;
  b jsonb;
  l jsonb;
  m jsonb;
  r jsonb;
begin
  update public.cities set
    wood = (p_resources->>'wood')::bigint,
    stone = (p_resources->>'stone')::bigint,
    food = (p_resources->>'food')::bigint,
    iron = (p_resources->>'iron')::bigint,
    gold = (p_resources->>'gold')::bigint,
    horses = (p_resources->>'horses')::bigint,
    resources_at = p_resources_at,
    research = coalesce(p_military->'research', research),
    research_job = case when p_military is null then research_job
                        else nullif(p_military->'researchJob', 'null'::jsonb) end,
    troops = coalesce(p_military->'troops', troops),
    training = coalesce(p_military->'training', training),
    version = version + 1,
    updated_at = now()
  where id = p_city_id and version = p_expected_version
  returning player_id, version into v_player, v_version;

  if not found then
    raise exception 'version_conflict' using errcode = 'P0001';
  end if;

  for b in select * from jsonb_array_elements(p_buildings) loop
    insert into public.city_buildings
      (city_id, building_type, level, target_level, construction_started_at, construction_ends_at, collected_at, banked)
    values
      (p_city_id, b->>'type', (b->>'level')::smallint, (b->>'targetLevel')::smallint,
       (b->>'startedAt')::timestamptz, (b->>'endsAt')::timestamptz,
       coalesce((b->>'collectedAt')::timestamptz, now()), coalesce((b->>'banked')::double precision, 0))
    on conflict (city_id, building_type) do update set
      level = excluded.level,
      target_level = excluded.target_level,
      construction_started_at = excluded.construction_started_at,
      construction_ends_at = excluded.construction_ends_at,
      collected_at = excluded.collected_at,
      banked = excluded.banked;
  end loop;

  for l in select * from jsonb_array_elements(p_ledger) loop
    insert into public.resource_ledger (player_id, city_id, request_id, reason, delta, balance_after)
    values (v_player, p_city_id, nullif(l->>'requestId', '')::uuid, l->>'reason', l->'delta', l->'balanceAfter');
  end loop;

  if p_effects is not null then
    -- Nueva marcha: siempre del dueño de la ciudad que se confirma.
    m := p_effects->'marchInsert';
    if m is not null and m <> 'null'::jsonb then
      insert into public.marches (id, player_id, city_id, attacker_name, target_kind, target_id, target_player_id,
                                  target_name, target_x, target_y, troops, loot, state, depart_at, arrive_at, return_at)
      values ((m->>'id')::uuid, v_player, p_city_id, m->>'attackerName', m->>'targetKind', (m->>'targetId')::uuid,
              nullif(m->>'targetPlayerId', '')::uuid, m->>'targetName', (m->>'targetX')::smallint, (m->>'targetY')::smallint,
              m->'troops', '{}'::jsonb, 'outbound',
              (m->>'departAt')::timestamptz, (m->>'arriveAt')::timestamptz, (m->>'returnAt')::timestamptz);
    end if;

    -- Cambio de estado: solo si sigue en el estado esperado y la ciudad es parte de la marcha.
    m := p_effects->'marchTransition';
    if m is not null and m <> 'null'::jsonb then
      update public.marches set state = m->>'to', troops = m->'troops', loot = m->'loot'
        where id = (m->>'id')::uuid and state = m->>'from'
          and (player_id = v_player or target_player_id = v_player);
      if not found then
        raise exception 'version_conflict' using errcode = 'P0001';
      end if;
    end if;

    for r in select * from jsonb_array_elements(coalesce(p_effects->'reports', '[]'::jsonb)) loop
      insert into public.battle_reports (id, march_id, attacker_id, defender_id, at, data)
      values ((r->>'id')::uuid, (r->>'marchId')::uuid, (r->>'attackerId')::uuid, nullif(r->>'defenderId', '')::uuid,
              (r->>'at')::timestamptz, r->'data');
    end loop;

    m := p_effects->'campDefeat';
    if m is not null and m <> 'null'::jsonb then
      update public.npc_camps set defeated_until = (m->>'until')::timestamptz
        where id = (m->>'id')::uuid and (defeated_until is null or defeated_until <= (m->>'at')::timestamptz);
      if not found then
        raise exception 'version_conflict' using errcode = 'P0001';
      end if;
    end if;
  end if;

  if p_quest is not null then
    update public.players
      set quests_claimed = array_append(quests_claimed, p_quest), updated_at = now()
      where id = v_player and not (p_quest = any(quests_claimed));
    if not found then
      raise exception 'quest_already_claimed' using errcode = '23505';
    end if;
  end if;

  if p_xp_delta <> 0 or p_gems_delta <> 0 then
    update public.players
      set xp = xp + p_xp_delta, gems = gems + p_gems_delta, updated_at = now()
      where id = v_player;
  end if;

  return v_version;
end;
$$;

revoke all on function public.imperium_commit_city(uuid, integer, jsonb, timestamptz, jsonb, jsonb, bigint, bigint, text, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.imperium_commit_city(uuid, integer, jsonb, timestamptz, jsonb, jsonb, bigint, bigint, text, jsonb, jsonb) to service_role;

-- Campamentos de bandidos (generados por apps/server/src/world/camps.ts).
insert into public.npc_camps (id, name, level, x, y) values
  ('143c574d-4032-4358-a292-14f4adca5c8a', 'Guarida de forajidos', 4, 48, 20),
  ('a1b45d13-a946-4bbe-ae55-61078a31879d', 'Cubil de mercenarios', 8, 26, 34),
  ('743a3184-d02f-442b-a503-5ad2eba3545a', 'Cubil de mercenarios', 7, 34, 42),
  ('c8aab4a6-1a8c-4c66-aa9d-9765921fbcef', 'Guarida de forajidos', 3, 32, 53),
  ('a8049688-9d9d-424c-a1f0-1f6eeebc904b', 'Campamento de bandidos', 1, 45, 23),
  ('716a4626-d2ba-4ffe-af19-4bdc0dfef92e', 'Campamento de bandidos', 2, 38, 40),
  ('4fbd2bcc-4d29-4e17-a478-fa8481ce7db5', 'Cubil de mercenarios', 8, 21, 25),
  ('347fbdca-96bd-4dd0-a30f-94584ff42136', 'Cubil de mercenarios', 7, 18, 39),
  ('73be5b99-55e3-4fc2-afff-7235c1a6dcd7', 'Guarida de forajidos', 4, 11, 24),
  ('6ddc5ae7-56a8-4499-a4a8-defc633dd143', 'Campamento de bandidos', 1, 42, 40),
  ('54271e5d-c303-4cf0-a94b-a3a934d7f8a9', 'Cubil de mercenarios', 7, 30, 23),
  ('6b41befd-e16b-4701-a006-68fedecf8e2f', 'Campamento de bandidos', 1, 27, 32),
  ('d7d3a71f-b613-44e7-a0f1-97662d30ea17', 'Bastión renegado', 10, 50, 48),
  ('5572dc12-5e37-49cd-a56a-b187e5ff70e2', 'Guarida de forajidos', 4, 24, 48),
  ('d955c1f5-9832-493f-ae52-b8601af8b263', 'Bastión renegado', 10, 49, 31),
  ('7b10d1db-b0cc-4944-a611-41ce367adaaa', 'Guarida de forajidos', 4, 39, 35),
  ('c860f6a5-28b4-442c-a9e7-d07b951e1f11', 'Campamento de bandidos', 2, 46, 28),
  ('5eb0993b-161c-4aaa-af1e-1221e8bc03c8', 'Cubil de mercenarios', 7, 41, 27),
  ('56eb25c2-48d9-4540-a4d6-b61656dcb591', 'Guarida de forajidos', 3, 45, 44),
  ('d2748335-3cce-4eb5-aee7-06ed1af8a65c', 'Bastión renegado', 10, 28, 29),
  ('e0a21de1-7bb3-4388-a959-223a8f266a79', 'Campamento de bandidos', 1, 34, 26),
  ('4fbf6b5e-ec69-42d5-ab2c-af82f1f3fbf9', 'Campamento de bandidos', 1, 7, 30),
  ('77d8bbc6-51ef-43c6-a867-25f8213e4fed', 'Guarida de forajidos', 4, 23, 31),
  ('bff36c22-3bcf-4355-acf7-6872e0a9ce7d', 'Cubil de mercenarios', 8, 50, 25),
  ('e7c90dde-efa9-45c3-ab6b-2ee4f71a0dc1', 'Fortín saqueador', 5, 30, 25),
  ('99ad5c9b-2272-4b19-a612-ed14af70445e', 'Campamento de bandidos', 1, 20, 18),
  ('398024fb-bd55-4417-adad-ca737de02bf7', 'Cubil de mercenarios', 7, 12, 25),
  ('c97d6db2-c0c4-44e6-ace2-961a060f3d60', 'Fortín saqueador', 6, 51, 22),
  ('d1f81128-242c-4bb2-ac65-cded9cf5bf43', 'Bastión renegado', 9, 16, 44),
  ('a9df66d4-4456-4ae5-a5aa-9dd69f47afa4', 'Campamento de bandidos', 2, 42, 41),
  ('17ed650c-b144-4284-a7b1-74f1026dbc6b', 'Fortín saqueador', 6, 43, 19),
  ('35cf0d58-f9cf-4423-a85e-4aeebfd491ac', 'Cubil de mercenarios', 7, 31, 53),
  ('d70f7648-14b0-44dd-af0a-0dc59fa61a5b', 'Campamento de bandidos', 2, 50, 39),
  ('dff1e194-517a-4bf9-ab33-bcc8a6f0ba3e', 'Cubil de mercenarios', 8, 31, 32),
  ('81a0d919-01d0-4732-a6ff-8394e9c9bd1b', 'Guarida de forajidos', 3, 40, 37),
  ('4953b86b-f132-4bfc-aee7-ff9b9e1152c1', 'Campamento de bandidos', 1, 10, 35),
  ('5534d8bd-d64c-4c1f-a455-6eb5bc019933', 'Cubil de mercenarios', 7, 20, 47),
  ('d206bf9b-579c-4477-a976-2a56dad55210', 'Fortín saqueador', 6, 51, 15),
  ('0ce44aa3-6fde-446d-a3fc-1a4dca33ba88', 'Guarida de forajidos', 4, 52, 38),
  ('fa66bdad-7ab7-4874-ab91-c2482a1bd224', 'Cubil de mercenarios', 7, 21, 51),
  ('7a188407-3f9f-4242-a6bf-9e52bfdc1cb0', 'Bastión renegado', 9, 55, 37),
  ('b054d9c8-15a1-4f75-a3eb-44ccadfa456e', 'Bastión renegado', 10, 37, 27),
  ('95c9d72d-bc8c-4ddf-a515-2d0e64915fef', 'Campamento de bandidos', 2, 32, 28),
  ('c8644ee8-4737-44a3-ab55-76ad069e6d4a', 'Guarida de forajidos', 4, 21, 11),
  ('55517061-b09b-480c-ac49-c651195890fc', 'Guarida de forajidos', 3, 48, 32),
  ('2d261a33-1032-4f0b-ab91-abc0b0cdb7dd', 'Fortín saqueador', 5, 54, 38),
  ('72e30c58-a036-470f-a1a1-1343bc53ef1e', 'Campamento de bandidos', 1, 23, 21),
  ('076e8558-3c9a-4338-ad64-3afcafaa194d', 'Campamento de bandidos', 1, 48, 38)
on conflict (id) do nothing;
