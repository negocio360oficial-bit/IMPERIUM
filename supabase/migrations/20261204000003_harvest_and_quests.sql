-- ════════════════════════════════════════════════════════════════════════
-- Fase 1: recolección manual de la producción y misiones de inicio.
-- ════════════════════════════════════════════════════════════════════════

-- Producción acumulada por edificio (se recolecta con un clic; el servidor
-- calcula cuánto corresponde a partir de collected_at y banked).
alter table public.city_buildings
  add column collected_at timestamptz not null default now(),
  add column banked double precision not null default 0 check (banked >= 0);

-- Misiones de inicio reclamadas (cada id una sola vez).
alter table public.players
  add column quests_claimed text[] not null default '{}';

alter table public.resource_ledger drop constraint resource_ledger_reason_check;
alter table public.resource_ledger add constraint resource_ledger_reason_check
  check (reason in ('starter_grant','construction_start','construction_complete','collect','quest_reward'));

drop function public.imperium_commit_city(uuid, integer, jsonb, timestamptz, jsonb, jsonb, bigint);

-- Confirma el nuevo estado de una ciudad con control de versión optimista.
-- Lanza 'version_conflict' si otro proceso la modificó; una request_id
-- repetida viola ledger_request_unique (23505) y revierte toda la operación.
-- p_quest: misión que se reclama en esta operación; si ya estaba reclamada
-- se lanza 23505 y no se aplica nada (anti-duplicación de recompensas).
create function public.imperium_commit_city(
  p_city_id uuid,
  p_expected_version integer,
  p_resources jsonb,
  p_resources_at timestamptz,
  p_buildings jsonb,
  p_ledger jsonb,
  p_xp_delta bigint default 0,
  p_gems_delta bigint default 0,
  p_quest text default null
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

revoke all on function public.imperium_commit_city(uuid, integer, jsonb, timestamptz, jsonb, jsonb, bigint, bigint, text) from public, anon, authenticated;
grant execute on function public.imperium_commit_city(uuid, integer, jsonb, timestamptz, jsonb, jsonb, bigint, bigint, text) to service_role;
