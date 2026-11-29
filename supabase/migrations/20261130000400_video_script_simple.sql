-- Simpler video scripts: a main message, the questions the video must answer (any number), and one free text body
-- that the marketing team member organizes into the video.
alter table public.video_scripts
  add column if not exists main_message text,
  add column if not exists questions jsonb not null default '[]'::jsonb,   -- ["question", …]
  add column if not exists body text;
notify pgrst, 'reload schema';
