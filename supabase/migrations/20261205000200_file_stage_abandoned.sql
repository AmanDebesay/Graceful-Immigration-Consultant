-- A file stage can be Open, Closed or Abandoned (the client stopped; the stage ends on closed_on like a closed one).
alter table public.file_stages add column if not exists abandoned_at timestamptz;
notify pgrst, 'reload schema';
