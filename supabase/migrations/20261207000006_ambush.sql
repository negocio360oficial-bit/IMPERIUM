-- ════════════════════════════════════════════════════════════════════════
-- Emboscadas: atacar ejércitos en camino.
-- Las marchas guardan su casilla de salida (para calcular su posición en el
-- tiempo) y, si son emboscadas, el tramo en el que estaba el objetivo.
-- La función de commit acepta varios cambios de estado en la misma
-- transacción (emboscador + emboscado).
-- ════════════════════════════════════════════════════════════════════════

alter table public.marches
  add column origin_x smallint,
  add column origin_y smallint,
  add column target_phase text check (target_phase in ('outbound','returning'));

alter table public.marches drop constraint marches_target_kind_check;
alter table public.marches add constraint marches_target_kind_check check (target_kind in ('camp','city','march'));

-- Marchas existentes: salida = casilla del reino del atacante.
update public.marches m
   set origin_x = least(63, greatest(0, floor(k.map_x * 64)))::smallint,
       origin_y = least(63, greatest(0, floor(k.map_y * 64)))::smallint
  from public.players p join public.kingdoms k on k.id = p.kingdom_id
 where p.id = m.player_id and m.origin_x is null;
update public.marches set origin_x = target_x, origin_y = target_y where origin_x is null;
alter table public.marches alter column origin_x set not null, alter column origin_y set not null;

create index marches_intercept_idx on public.marches (target_id) where target_kind = 'march' and state = 'outbound';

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
                                  target_name, target_x, target_y, origin_x, origin_y, target_phase,
                                  troops, loot, state, depart_at, arrive_at, return_at)
      values ((m->>'id')::uuid, v_player, p_city_id, m->>'attackerName', m->>'targetKind', (m->>'targetId')::uuid,
              nullif(m->>'targetPlayerId', '')::uuid, m->>'targetName', (m->>'targetX')::smallint, (m->>'targetY')::smallint,
              (m->>'originX')::smallint, (m->>'originY')::smallint, nullif(m->>'targetPhase', ''),
              m->'troops', '{}'::jsonb, 'outbound',
              (m->>'departAt')::timestamptz, (m->>'arriveAt')::timestamptz, (m->>'returnAt')::timestamptz);
    end if;

    -- Cambio de estado: solo si sigue en el estado esperado y la ciudad es parte de la marcha.
    -- Cambios de estado: solo si siguen en el estado esperado y la ciudad que se confirma
    -- participa (dueña, objetivo o autora de la emboscada contra esa marcha).
    for t in select * from jsonb_array_elements(
        case when p_effects->'marchTransition' is null or p_effects->'marchTransition' = 'null'::jsonb then '[]'::jsonb
             else jsonb_build_array(p_effects->'marchTransition') end
        || coalesce(p_effects->'extraTransitions', '[]'::jsonb)) loop
      update public.marches mm set state = t->>'to', troops = t->'troops', loot = t->'loot'
        where mm.id = (t->>'id')::uuid and mm.state = t->>'from'
          and (mm.player_id = v_player or mm.target_player_id = v_player
               or exists (select 1 from public.marches y
                          where y.target_kind = 'march' and y.target_id = mm.id and y.player_id = v_player));
      if not found then
        raise exception 'version_conflict' using errcode = 'P0001';
      end if;
    end loop;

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
