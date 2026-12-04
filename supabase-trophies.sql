-- Reshaps · Trophies / Showcase
-- Run once in the Supabase SQL Editor.

alter table public.players
  add column if not exists trophy_showcase jsonb not null default '[]'::jsonb;
