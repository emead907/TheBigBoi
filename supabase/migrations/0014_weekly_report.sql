-- Gym Stars Hub · weekly report (Mon–Sat)
-- The numbers the Hub can't count on its own: drops (from a SportsEngine report staff upload each week)
-- and how many students are enrolled. One row per gym per week; week_start is the Monday.
create table if not exists public.weekly_numbers (
  gym_id      uuid not null references public.gyms(id) on delete cascade,
  week_start  date not null,
  drops       int,
  drop_names  text[] not null default '{}',   -- who dropped, from the uploaded report
  enrolled    int,                            -- students currently enrolled
  file_name   text,
  updated_by  text,
  updated_at  timestamptz not null default now(),
  primary key (gym_id, week_start)
);

alter table public.weekly_numbers enable row level security;
drop policy if exists weekly_numbers_rw on public.weekly_numbers;
create policy weekly_numbers_rw on public.weekly_numbers for all using (is_member(gym_id)) with check (is_member(gym_id));
