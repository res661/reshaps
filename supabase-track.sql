-- Reshaps · explicit track fields for reliable real-user playback
-- Run once in Supabase SQL Editor.

alter table public.players
  add column if not exists track_title text,
  add column if not exists track_artist text,
  add column if not exists track_cover text,
  add column if not exists track_preview_url text;
