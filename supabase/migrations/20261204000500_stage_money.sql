-- Which file stage a payment, trust deposit or invoice belongs to, when the dates alone don't say it (e.g. the stage 2
-- retainer arrived before stage 1 was closed). Kept beside the money records, which are never changed for this.
-- Without a row here, a record belongs to the stage its date falls in.
create table if not exists public.stage_money (
  kind        text not null check (kind in ('trust', 'invoice', 'payment')),
  row_id      uuid not null,
  contact_id  uuid not null references public.contacts(id) on delete cascade,
  stage_no    int not null check (stage_no >= 1),
  note        text check (char_length(note) <= 500),
  set_by      uuid references public.profiles(id) on delete set null default auth.uid(),
  set_at      timestamptz not null default now(),
  primary key (kind, row_id)
);
create index if not exists stage_money_c on public.stage_money (contact_id);
alter table public.stage_money enable row level security;
drop policy if exists stage_money_select on public.stage_money;
drop policy if exists stage_money_write on public.stage_money;
create policy stage_money_select on public.stage_money for select to authenticated using (public.has_perm('finance.view'));
create policy stage_money_write on public.stage_money for all to authenticated using (public.has_perm('finance.manage')) with check (public.has_perm('finance.manage'));
