-- ════════════════════════════════════════════════════════════════════════
-- Taller de asedio, aldeas, islas y marina.
-- * Edificios nuevos: workshop (Taller de asedio) y harbor (Puerto).
-- * cities.tools / cities.crafting: herramientas fabricadas y cola del Taller.
-- * marches.tools: herramientas de asalto que lleva un ejército.
-- * villages: aldeas conquistables (en tierra y en islas) con tributo.
-- Todo lo valida el servidor; el cliente no tiene acceso a estas tablas.
-- ════════════════════════════════════════════════════════════════════════

alter table public.city_buildings drop constraint city_buildings_building_type_check;
alter table public.city_buildings add constraint city_buildings_building_type_check
  check (building_type in ('castle','town_hall','farm','sawmill','quarry','iron_mine','warehouse','barracks',
                           'smithy','academy','market','wall','watchtower','workshop','harbor'));

alter table public.cities add column tools jsonb not null default '{}'::jsonb check (jsonb_typeof(tools) = 'object');
alter table public.cities add column crafting jsonb not null default '[]'::jsonb check (jsonb_typeof(crafting) = 'array');

alter table public.marches add column tools jsonb not null default '{}'::jsonb check (jsonb_typeof(tools) = 'object');
alter table public.marches drop constraint marches_target_kind_check;
alter table public.marches add constraint marches_target_kind_check check (target_kind in ('camp','city','march','village'));

create table public.villages (
  id uuid primary key,
  name text not null,
  level smallint not null check (level between 1 and 10),
  x smallint not null,
  y smallint not null,
  island boolean not null default false,
  owner_id uuid references public.players(id) on delete set null,
  collected_at timestamptz not null default date_trunc('milliseconds', now())
);
create index villages_owner_idx on public.villages (owner_id);
alter table public.villages enable row level security;
revoke all on public.villages from anon, authenticated;

alter table public.resource_ledger drop constraint resource_ledger_reason_check;
alter table public.resource_ledger add constraint resource_ledger_reason_check
  check (reason in ('starter_grant','construction_start','construction_complete','collect','quest_reward',
                    'research_start','research_complete','train_start','train_complete',
                    'march_start','march_return','raid_loss','speedup',
                    'craft_start','craft_complete','village_tribute'));

insert into public.villages (id, name, level, x, y, island) values
  ('ed6d814c-0093-48ec-b3ed-42d3a860cc90', 'Aldea de Robledo', 6, 38, 23, false),
  ('139e9b54-1150-45ae-ba1c-56d0f76b492c', 'Villa del Molino', 1, 55, 31, false),
  ('e3eec238-b62f-4124-b32e-9cef68c16ed3', 'Aldea del Vado', 1, 30, 36, false),
  ('15cd19e5-f6a3-4e91-b0cc-61eff7735f6c', 'Pueblo de Encinar', 1, 21, 28, false),
  ('ce3f250b-05cc-45f2-bd63-e72296e9f5d8', 'Aldea de Piedrahita', 6, 14, 17, false),
  ('5fb4f9a8-47b5-4eaf-b25d-ae16b6290a7f', 'Villa de los Sauces', 2, 55, 41, false),
  ('aac9c948-a55b-4972-b69b-ab2044115066', 'Aldea del Cerro', 5, 40, 43, false),
  ('ac90a3a8-3076-4f9c-bd96-ec0fc3a9efb9', 'Pueblo de Valdelobos', 8, 18, 28, false),
  ('a5fa4b5f-156e-4f59-bf22-050683fe0af9', 'Aldea de Fuentefría', 4, 41, 16, false),
  ('65bfb4be-bd5d-47e3-b656-1eab7d4384aa', 'Villa del Trigo', 2, 17, 14, false),
  ('0cfe4d38-7e12-4f6d-b8f1-c522a3eadd29', 'Aldea de Robledo', 1, 35, 10, false),
  ('bb3cf567-f9fd-4d30-b55c-88808b07483a', 'Villa del Molino', 2, 29, 51, false),
  ('02ef842c-490d-4dd6-bf9e-a082c148ddce', 'Aldea del Vado', 2, 36, 48, false),
  ('35c75294-f144-495b-b231-2f920217f997', 'Pueblo de Encinar', 7, 48, 45, false),
  ('3744111b-52b5-4bc7-b322-350ceaf9d444', 'Aldea de Piedrahita', 3, 27, 26, false),
  ('b1d57c0b-3ede-47ae-b9a1-830d24e88ab4', 'Villa de los Sauces', 4, 27, 20, false),
  ('6a952ed5-0a4e-4d07-bd02-4d48f25b8e84', 'Aldea del Cerro', 3, 46, 13, false),
  ('6f2ce025-7cd8-44d0-bcc8-539c38c83f08', 'Pueblo de Valdelobos', 8, 25, 53, false),
  ('a10ce026-da0b-463f-babb-1f6847bef8b4', 'Aldea de Fuentefría', 1, 20, 32, false),
  ('4a5c2972-9da4-45a7-b5d9-fafce2415484', 'Villa del Trigo', 4, 44, 52, false),
  ('ac9e9864-d17d-47aa-b776-fa730bc673a6', 'Puerto Gaviota', 7, 6, 7, true),
  ('88a03793-a884-448c-bf4a-839df7d5b027', 'Ámbar Viejo', 8, 57, 6, true),
  ('453dc266-48ab-4c48-b83c-aacba8d29008', 'Faro Brumoso', 9, 6, 57, true),
  ('ac12e6c3-73ba-4c78-b82a-d22690ee7bb2', 'Roca del Dragón', 10, 57, 57, true)
on conflict (id) do nothing;

create or replace function public.imperium_commit_city(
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
  t jsonb;
  g jsonb;
  v jsonb;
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
    tools = coalesce(p_military->'tools', tools),
    crafting = coalesce(p_military->'crafting', crafting),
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
      insert into public.marches (id, player_id, city_id, attacker_name, target_kind, mission, target_id, target_player_id,
                                  target_name, target_x, target_y, origin_x, origin_y, target_phase,
                                  troops, tools, loot, state, depart_at, arrive_at, return_at)
      values ((m->>'id')::uuid, v_player, p_city_id, m->>'attackerName', m->>'targetKind', coalesce(m->>'mission', 'attack'), (m->>'targetId')::uuid,
              nullif(m->>'targetPlayerId', '')::uuid, m->>'targetName', (m->>'targetX')::smallint, (m->>'targetY')::smallint,
              (m->>'originX')::smallint, (m->>'originY')::smallint, nullif(m->>'targetPhase', ''),
              m->'troops', coalesce(m->'tools', '{}'::jsonb), '{}'::jsonb, 'outbound',
              (m->>'departAt')::timestamptz, (m->>'arriveAt')::timestamptz, (m->>'returnAt')::timestamptz);
    end if;

    -- Cambios de estado: solo si siguen en el estado esperado y la ciudad que se confirma
    -- participa: dueña de la marcha, objetivo (ciudad atacada o reforzada), autora de una
    -- emboscada contra esa marcha, o atacante del mismo campamento (batallas con varios ejércitos).
    for t in select * from jsonb_array_elements(
        case when p_effects->'marchTransition' is null or p_effects->'marchTransition' = 'null'::jsonb then '[]'::jsonb
             else jsonb_build_array(p_effects->'marchTransition') end
        || coalesce(p_effects->'extraTransitions', '[]'::jsonb)) loop
      update public.marches mm set state = t->>'to', troops = t->'troops', loot = t->'loot',
             return_at = coalesce(nullif(t->>'returnAt', '')::timestamptz, mm.return_at),
             depart_at = coalesce(nullif(t->>'departAt', '')::timestamptz, mm.depart_at),
             arrive_at = coalesce(nullif(t->>'arriveAt', '')::timestamptz, mm.arrive_at)
        where mm.id = (t->>'id')::uuid and mm.state = t->>'from'
          and (mm.player_id = v_player or mm.target_player_id = v_player
               or exists (select 1 from public.marches y
                          where y.target_kind = 'march' and y.target_id = mm.id and y.player_id = v_player)
               or (mm.target_kind in ('camp','village') and exists (select 1 from public.marches y
                          where y.target_kind = mm.target_kind and y.target_id = mm.target_id and y.player_id = v_player)));
      if not found then
        raise exception 'version_conflict' using errcode = 'P0001';
      end if;
    end loop;

    for g in select * from jsonb_array_elements(coalesce(p_effects->'xpGrants', '[]'::jsonb)) loop
      update public.players set xp = xp + greatest(0, least(100000, (g->>'xp')::bigint)), updated_at = now()
        where id = (g->>'playerId')::uuid;
    end loop;

    for r in select * from jsonb_array_elements(coalesce(p_effects->'reports', '[]'::jsonb)) loop
      insert into public.battle_reports (id, march_id, attacker_id, defender_id, participants, at, data)
      values ((r->>'id')::uuid, (r->>'marchId')::uuid, (r->>'attackerId')::uuid, nullif(r->>'defenderId', '')::uuid,
              coalesce((select array_agg(x::uuid) from jsonb_array_elements_text(coalesce(r->'participants', '[]'::jsonb)) x), '{}'),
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

    -- Aldeas: cambio de dueño (o reinicio del tributo) solo si sigue siendo del dueño esperado,
    -- y solo desde la ciudad de quien la atacó.
    v := p_effects->'villageCapture';
    if v is not null and v <> 'null'::jsonb then
      update public.villages vv set owner_id = nullif(v->>'owner', '')::uuid, collected_at = (v->>'at')::timestamptz
        where vv.id = (v->>'id')::uuid
          and vv.owner_id is not distinct from nullif(v->>'expectedOwner', '')::uuid
          and (nullif(v->>'owner', '')::uuid is null or nullif(v->>'owner', '')::uuid = v_player
               or nullif(v->>'owner', '')::uuid = vv.owner_id)
          and exists (select 1 from public.marches y where y.target_kind = 'village' and y.target_id = vv.id and y.player_id = v_player);
      if not found then
        raise exception 'version_conflict' using errcode = 'P0001';
      end if;
    end if;

    -- Tributo recogido: solo aldeas propias y una sola vez por intervalo.
    for v in select * from jsonb_array_elements(coalesce(p_effects->'villageCollect', '[]'::jsonb)) loop
      update public.villages vv set collected_at = (v->>'at')::timestamptz
        where vv.id = (v->>'id')::uuid and vv.owner_id = v_player
          and date_trunc('milliseconds', vv.collected_at) = (v->>'expectedCollectedAt')::timestamptz
          and (v->>'at')::timestamptz <= now() + interval '5 seconds';
      if not found then
        raise exception 'version_conflict' using errcode = 'P0001';
      end if;
    end loop;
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
      where id = v_player and gems + p_gems_delta >= 0;
    if not found then
      raise exception 'insufficient_gems' using errcode = 'P0001';
    end if;
  end if;

  return v_version;
end;
$$;

revoke all on function public.imperium_commit_city(uuid, integer, jsonb, timestamptz, jsonb, jsonb, bigint, bigint, text, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.imperium_commit_city(uuid, integer, jsonb, timestamptz, jsonb, jsonb, bigint, bigint, text, jsonb, jsonb) to service_role;
