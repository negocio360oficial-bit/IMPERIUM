-- La vuelta empieza al terminar la batalla (depart_at puede ser posterior a arrive_at).
alter table public.marches drop constraint marches_check;
alter table public.marches add constraint marches_check check (return_at >= arrive_at and return_at >= depart_at);
