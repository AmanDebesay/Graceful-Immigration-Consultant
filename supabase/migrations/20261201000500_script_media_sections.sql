-- Video script files in three sections instead of one pile:
--   brief → From the office (reference images, logos, examples the owner/RCIC attach)
--   work  → Raw footage & drafts (the marketing person's clips and rough cuts)
--   final → Final video (the finished cut, ready for RCIC approval)
-- Each section is its own OneDrive sub-folder inside the script's folder.
alter table public.video_script_media add column if not exists section text not null default 'brief';
alter table public.video_script_media drop constraint if exists video_script_media_section_ck;
alter table public.video_script_media add constraint video_script_media_section_ck check (section in ('brief', 'work', 'final'));

-- Files uploaded before this: the marketing person's go to "Raw footage & drafts", everyone else's to "From the office".
update public.video_script_media m set section = 'work'
  where section = 'brief' and exists (select 1 from public.profiles p where p.id = m.uploaded_by and p.role = 'marketing');

create index if not exists video_script_media_sec on public.video_script_media (script_id, section, created_at);
