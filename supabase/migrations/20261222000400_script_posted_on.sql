-- Video scripts: where each one is posted. One entry per platform, e.g.
--   {"TikTok": {"at": "2026-12-20T15:00:00Z", "url": "https://www.tiktok.com/...", "by": "<profile id>"}}
-- posted_at stays "posted on every chosen platform" (set by the app when the last one is ticked).
alter table public.video_scripts add column if not exists posted_on jsonb not null default '{}'::jsonb;

-- Scripts already marked posted count as posted on all their platforms (no links yet).
update public.video_scripts s
   set posted_on = (select coalesce(jsonb_object_agg(p, jsonb_build_object('at', s.posted_at)), '{}'::jsonb) from unnest(s.platforms) p)
 where s.posted_at is not null and s.posted_on = '{}'::jsonb and coalesce(array_length(s.platforms, 1), 0) > 0;
