-- Submission letters: the standard letterhead (text, alignment, logo position and sizes), edited by double-clicking
-- the letterhead on a letter. A letter can also keep its own letterhead in submission_letters.data.letterhead.
alter table public.org_settings add column if not exists letterhead jsonb;
