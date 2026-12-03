-- ════════════════════════════════════════════════════════════════════════
-- Fase 2: investigación en la Academia y ejército en el Cuartel.
-- El estado se guarda en la ciudad como JSON validado por el servidor; solo
-- la función de commit (service_role) puede escribirlo.
-- ════════════════════════════════════════════════════════════════════════

alter table public.cities
  add column research jsonb not null default '{}'::jsonb
    check (jsonb_typeof(research) = 'object'),
  add column research_job jsonb
    check (research_job is null or jsonb_typeof(research_job) = 'object'),
  add column troops jsonb not null default '{}'::jsonb
    check (jsonb_typeof(troops) = 'object'),
  add column training jsonb not null default '[]'::jsonb
    check (jsonb_typeof(training) = 'array' and jsonb_array_length(training) <= 5);

alter table public.resource_ledger drop constraint resource_ledger_reason_check;
alter table public.resource_ledger add constraint resource_ledger_reason_check
  check (reason in ('starter_grant','construction_start','construction_complete','collect','quest_reward',
                    'research_start','research_complete','train_start','train_complete'));

-- Alta de jugador: acepta investigación y tropas iniciales (perfil demo).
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

  insert into public.cities (player_id, name, wood, stone, food, iron, gold, horses, resources_at, research, troops)
  values ((p_player->>'id')::uuid, p_city->>'name',
          (p_city->'resources'->>'wood')::bigint, (p_city->'resources'->>'stone')::bigint,
          (p_city->'resources'->>'food')::bigint, (p_city->'resources'->>'iron')::bigint,
          (p_city->'resources'->>'gold')::bigint, (p_city->'resources'->>'horses')::bigint,
          (p_city->>'resources_at')::timestamptz,
          coalesce(p_city->'research', '{}'::jsonb), coalesce(p_city->'troops', '{}'::jsonb))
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

drop function public.imperium_commit_city(uuid, integer, jsonb, timestamptz, jsonb, jsonb, bigint, bigint, text);

-- Confirma el nuevo estado de una ciudad con control de versión optimista.
-- p_military: {research, researchJob, troops, training}; si es null no se toca.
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
  p_military jsonb default null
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

revoke all on function public.imperium_commit_city(uuid, integer, jsonb, timestamptz, jsonb, jsonb, bigint, bigint, text, jsonb) from public, anon, authenticated;
grant execute on function public.imperium_commit_city(uuid, integer, jsonb, timestamptz, jsonb, jsonb, bigint, bigint, text, jsonb) to service_role;
revoke all on function public.imperium_create_player(jsonb, jsonb, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.imperium_create_player(jsonb, jsonb, jsonb, jsonb) to service_role;
