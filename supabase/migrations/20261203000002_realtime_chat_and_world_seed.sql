-- ════════════════════════════════════════════════════════════════════════
-- IMPERIUM · Chat en tiempo real (Supabase Realtime) y siembra del mundo
-- ════════════════════════════════════════════════════════════════════════

-- Lectura del chat: mundo para cualquier jugador autenticado; alianza solo
-- para sus miembros. La escritura sigue siendo exclusiva del servidor
-- (Edge Function `game`), que valida, limpia y limita la frecuencia.
create policy "chat de mundo legible" on public.chat_messages
  for select to authenticated using (channel in ('world', 'system'));

create policy "chat de alianza legible por miembros" on public.chat_messages
  for select to authenticated using (
    channel = 'alliance'
    and alliance_id = (select p.alliance_id from public.players p where p.id = (select auth.uid()))
  );

-- Publica los inserts de chat por Realtime (respeta RLS).
alter publication supabase_realtime add table public.chat_messages;

-- Reinos controlados por el sistema (bots).
insert into public.kingdoms (name, kind, color, map_x, map_y, power) values
  ('Marca de Hierroalto',        'feudal_lord',  '#7a4fa8', 0.78, 0.22, 2400000),
  ('Ducado de Brumafría',        'neutral',      '#3f6fb5', 0.42, 0.18, 1850000),
  ('Clan del Cuervo Rojo',       'bandits',      '#b23a32', 0.66, 0.52,  980000),
  ('Liga Mercante de Saltmar',   'merchants',    '#c99a2e', 0.24, 0.42,  640000),
  ('Hueste de los Páramos',      'neutral_army', '#5d8a3a', 0.36, 0.76, 1320000),
  ('Señorío de Robledal',        'feudal_lord',  '#2f8a7a', 0.84, 0.68, 1560000),
  ('Condado de Piedragris',      'neutral',      '#8a7f6b', 0.14, 0.16,  720000)
on conflict (name) do nothing;

-- Eventos de la Temporada I (informativos: preview = true).
insert into public.game_events (kind, title, subtitle, starts_at, ends_at, preview, max_progress) values
  ('invasion', 'Invasión Bárbara', 'Hordas del norte asedian las fronteras', now() - interval '1 hour', now() + interval '2 days 14 hours', true, null),
  ('season',   'Temporada I',      'Conquista del Norte',                    now() - interval '2 days', now() + interval '12 days 8 hours', true, null),
  ('pass',     'Pase Imperial',    'Recompensas de temporada',               now() - interval '2 days', now() + interval '12 days 8 hours', true, 50);

insert into public.chat_messages (channel, sender_name, sender_kind, body) values
  ('world', 'Heraldo', 'system', 'Bienvenidos al Reino de Valdoria. Que vuestras murallas resistan y vuestros graneros rebosen.');
