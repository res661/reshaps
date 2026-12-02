-- Reshaps · Closed Alpha access
-- Run once in the Supabase SQL Editor.

alter table public.players
  add column if not exists has_vip_access boolean not null default false;

create index if not exists players_vip_access_idx
  on public.players (has_vip_access)
  where has_vip_access = true;
