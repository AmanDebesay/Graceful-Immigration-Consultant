-- Our own client file number: every contact gets one (GIC-<year added>-0001), shown on the client page, the contacts
-- list, exports and search. It never changes once given. Case numbers (GI-…) stay as they are, one per application.
-- Phone numbers are also kept as a matching key (the last 9 digits), so the same phone typed with or without the
-- country code, spaces or a leading 0 is found by search and by the duplicate check. It is a second way to find a
-- client, not an ID: families share phones and numbers change.
create sequence if not exists public.client_file_seq start 1;

alter table public.contacts add column if not exists file_no text;
alter table public.contacts add column if not exists phone_key text
  generated always as (nullif(right(regexp_replace(coalesce(phone, ''), '\D', '', 'g'), 9), '')) stored;

-- 0001 … 9999, then 10000 and up (never cut short)
create or replace function public.file_seq_text(n bigint) returns text language sql immutable as $$ select lpad(n::text, greatest(4, length(n::text)), '0') $$;

-- Number the existing contacts in the order they were added (triggers paused, so "last update" and the audit log stay as they are)
alter table public.contacts disable trigger user;
with n as (select id, created_at, row_number() over (order by created_at, id) as k from public.contacts where file_no is null)
update public.contacts c set file_no = 'GIC-' || to_char(n.created_at at time zone 'America/Edmonton', 'YYYY') || '-' || public.file_seq_text(n.k + (select count(*) from public.contacts where file_no is not null))
from n where c.id = n.id;
alter table public.contacts enable trigger user;
select setval('public.client_file_seq', greatest((select count(*) from public.contacts), 1), (select count(*) from public.contacts) > 0);

alter table public.contacts alter column file_no set not null;
create unique index if not exists contacts_file_no_uidx on public.contacts (file_no);
create index if not exists contacts_phone_key_idx on public.contacts (phone_key);

-- The number is given once and kept
create or replace function public.contacts_keep_file_no() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    new.file_no := 'GIC-' || to_char(now() at time zone 'America/Edmonton', 'YYYY') || '-' || public.file_seq_text(nextval('public.client_file_seq'));
  else
    new.file_no := old.file_no;
  end if;
  return new;
end $$;
drop trigger if exists contacts_keep_file_no on public.contacts;
create trigger contacts_keep_file_no before insert or update of file_no on public.contacts for each row execute function public.contacts_keep_file_no();
