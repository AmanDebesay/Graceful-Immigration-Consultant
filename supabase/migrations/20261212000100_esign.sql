-- Graceful Sign: our own e-signature (like DocuSign) for any PDF.
--   sign_envelopes  one document sent for signature (the original PDF and, when complete, the signed PDF)
--   sign_signers    the people who sign it, optionally in order; each has a private link
--   sign_fields     boxes placed on the pages for each signer (signature, initials, date, name, text, checkbox)
--   sign_events     the audit trail (sent, opened, code checked, signed, declined, reminded, completed …)
--   sign_secrets    one-time email codes and signing sessions (server only: no one can read them from the app)
--   sign_templates  saved documents with their fields, to reuse for forms used often
-- Files live in the private storage bucket 'esign' under <envelope id>/… and <template id>/….

insert into public.permissions (key, label, category) values
  ('esign.view', 'See documents sent for e-signature', 'E-signature'),
  ('esign.send', 'Prepare and send documents for e-signature', 'E-signature')
on conflict (key) do nothing;
insert into public.role_permissions (role, permission) values
  ('rcic', 'esign.view'), ('rcic', 'esign.send'),
  ('case_manager', 'esign.view'), ('case_manager', 'esign.send'),
  ('assistant', 'esign.view')
on conflict do nothing;

create table if not exists public.sign_envelopes (
  id                uuid primary key default gen_random_uuid(),
  title             text not null,
  message           text,
  contact_id        uuid references public.contacts(id) on delete set null,
  case_id           uuid references public.cases(id) on delete set null,
  template_id       uuid,
  status            text not null default 'draft' check (status in ('draft', 'sent', 'completed', 'declined', 'voided', 'expired')),
  in_order          boolean not null default false,
  ircc_esign        text not null default 'na' check (ircc_esign in ('na', 'yes', 'no', 'check')),
  original_path     text,
  original_name     text,
  original_sha256   text,
  page_count        int,
  final_path        text,
  final_sha256      text,
  expires_days      int not null default 30 check (expires_days between 1 and 180),
  remind_days       int not null default 3 check (remind_days between 0 and 30),
  expires_at        timestamptz,
  sent_at           timestamptz,
  completed_at      timestamptz,
  voided_reason     text,
  drive_item_id     text,
  created_by        uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index if not exists sign_envelopes_status on public.sign_envelopes (status, created_at desc);
create index if not exists sign_envelopes_contact on public.sign_envelopes (contact_id);

create table if not exists public.sign_signers (
  id               uuid primary key default gen_random_uuid(),
  envelope_id      uuid not null references public.sign_envelopes(id) on delete cascade,
  name             text not null,
  email            text not null,
  role_label       text,
  sign_order       int not null default 1,
  color            text not null default '#2563EB',
  token            uuid not null unique default gen_random_uuid(),
  status           text not null default 'waiting' check (status in ('waiting', 'sent', 'viewed', 'signed', 'declined')),
  sent_at          timestamptz,
  last_reminded_at timestamptz,
  viewed_at        timestamptz,
  verified_at      timestamptz,
  signed_at        timestamptz,
  signed_name      text,
  signature        text,      -- PNG data URL, or the typed name
  initials         text,      -- PNG data URL, or typed initials
  ip               text,
  user_agent       text,
  decline_reason   text,
  created_at       timestamptz not null default now()
);
create index if not exists sign_signers_env on public.sign_signers (envelope_id, sign_order);
create index if not exists sign_signers_email on public.sign_signers (lower(email));

create table if not exists public.sign_fields (
  id           uuid primary key default gen_random_uuid(),
  envelope_id  uuid not null references public.sign_envelopes(id) on delete cascade,
  signer_id    uuid not null references public.sign_signers(id) on delete cascade,
  page         int not null check (page >= 1),
  x            numeric not null check (x >= 0 and x <= 1),   -- left edge, as a share of the page width
  y            numeric not null check (y >= 0 and y <= 1),   -- top edge, as a share of the page height
  w            numeric not null check (w > 0 and w <= 1),
  h            numeric not null check (h > 0 and h <= 1),
  kind         text not null check (kind in ('signature', 'initials', 'date', 'name', 'text', 'checkbox')),
  label        text,
  required     boolean not null default true,
  value        text
);
create index if not exists sign_fields_env on public.sign_fields (envelope_id);

create table if not exists public.sign_events (
  id           uuid primary key default gen_random_uuid(),
  envelope_id  uuid not null references public.sign_envelopes(id) on delete cascade,
  signer_id    uuid references public.sign_signers(id) on delete set null,
  kind         text not null,
  detail       jsonb not null default '{}',
  ip           text,
  user_agent   text,
  actor_id     uuid references public.profiles(id) on delete set null,
  created_at   timestamptz not null default now()
);
create index if not exists sign_events_env on public.sign_events (envelope_id, created_at);

create table if not exists public.sign_secrets (
  signer_id           uuid primary key references public.sign_signers(id) on delete cascade,
  otp_hash            text,
  otp_expires_at      timestamptz,
  otp_tries           int not null default 0,
  otp_sent_count      int not null default 0,
  otp_window_start    timestamptz,
  session_hash        text,
  session_expires_at  timestamptz
);

create table if not exists public.sign_templates (
  id           uuid primary key default gen_random_uuid(),
  title        text not null,
  message      text,
  file_path    text not null,
  file_name    text,
  page_count   int,
  ircc_esign   text not null default 'na' check (ircc_esign in ('na', 'yes', 'no', 'check')),
  in_order     boolean not null default false,
  roles        jsonb not null default '[]',   -- [{label, order, color}]
  fields       jsonb not null default '[]',   -- [{role, page, x, y, w, h, kind, label, required}]
  created_by   uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

alter table public.sign_envelopes enable row level security;
alter table public.sign_signers   enable row level security;
alter table public.sign_fields    enable row level security;
alter table public.sign_events    enable row level security;
alter table public.sign_secrets   enable row level security;   -- no policies: server only
alter table public.sign_templates enable row level security;

-- Envelopes: everyone with esign.view reads; esign.send creates and edits drafts. Sending, voiding and
-- completing happen on the server or through the functions below.
drop policy if exists se_select on public.sign_envelopes;
create policy se_select on public.sign_envelopes for select to authenticated using (public.has_perm('esign.view') or public.has_perm('esign.send'));
drop policy if exists se_insert on public.sign_envelopes;
create policy se_insert on public.sign_envelopes for insert to authenticated with check (public.has_perm('esign.send') and status = 'draft');
drop policy if exists se_update on public.sign_envelopes;
create policy se_update on public.sign_envelopes for update to authenticated using (public.has_perm('esign.send') and status = 'draft') with check (status = 'draft');
drop policy if exists se_delete on public.sign_envelopes;
create policy se_delete on public.sign_envelopes for delete to authenticated using (public.has_perm('esign.send') and status = 'draft');

create or replace function public._esign_draft(p_env uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.sign_envelopes where id = p_env and status = 'draft')
$$;
revoke all on function public._esign_draft(uuid) from public, anon;
grant execute on function public._esign_draft(uuid) to authenticated;

drop policy if exists ss_select on public.sign_signers;
create policy ss_select on public.sign_signers for select to authenticated using (public.has_perm('esign.view') or public.has_perm('esign.send'));
drop policy if exists ss_write on public.sign_signers;
create policy ss_write on public.sign_signers for all to authenticated
  using (public.has_perm('esign.send') and public._esign_draft(envelope_id))
  with check (public.has_perm('esign.send') and public._esign_draft(envelope_id) and status = 'waiting');

drop policy if exists sf_select on public.sign_fields;
create policy sf_select on public.sign_fields for select to authenticated using (public.has_perm('esign.view') or public.has_perm('esign.send'));
drop policy if exists sf_write on public.sign_fields;
create policy sf_write on public.sign_fields for all to authenticated
  using (public.has_perm('esign.send') and public._esign_draft(envelope_id))
  with check (public.has_perm('esign.send') and public._esign_draft(envelope_id) and value is null);

drop policy if exists sev_select on public.sign_events;
create policy sev_select on public.sign_events for select to authenticated using (public.has_perm('esign.view') or public.has_perm('esign.send'));

drop policy if exists st_select on public.sign_templates;
create policy st_select on public.sign_templates for select to authenticated using (public.has_perm('esign.view') or public.has_perm('esign.send'));
drop policy if exists st_write on public.sign_templates;
create policy st_write on public.sign_templates for all to authenticated using (public.has_perm('esign.send')) with check (public.has_perm('esign.send'));

-- Files
insert into storage.buckets (id, name, public, file_size_limit) values ('esign', 'esign', false, 26214400) on conflict (id) do nothing;
drop policy if exists esign_files_read on storage.objects;
create policy esign_files_read on storage.objects for select to authenticated
  using (bucket_id = 'esign' and (public.has_perm('esign.view') or public.has_perm('esign.send')));
drop policy if exists esign_files_write on storage.objects;
create policy esign_files_write on storage.objects for insert to authenticated with check (bucket_id = 'esign' and public.has_perm('esign.send'));
drop policy if exists esign_files_delete on storage.objects;
create policy esign_files_delete on storage.objects for delete to authenticated using (bucket_id = 'esign' and public.has_perm('esign.send'));

-- Cancel a document that was sent (the links stop working). A reason is required and kept in the audit trail.
create or replace function public.esign_void(p_id uuid, p_reason text) returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.has_perm('esign.send') then raise exception 'You do not have permission to cancel documents.'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Give a reason for cancelling.'; end if;
  update public.sign_envelopes set status = 'voided', voided_reason = trim(p_reason), updated_at = now()
    where id = p_id and status = 'sent';
  if not found then raise exception 'Only a document waiting for signatures can be cancelled.'; end if;
  delete from public.sign_secrets where signer_id in (select id from public.sign_signers where envelope_id = p_id);
  insert into public.sign_events (envelope_id, kind, detail, actor_id) values (p_id, 'voided', jsonb_build_object('reason', trim(p_reason)), auth.uid());
end $$;
revoke all on function public.esign_void(uuid, text) from public, anon;
grant execute on function public.esign_void(uuid, text) to authenticated;

-- Change the expiry of a document that is waiting (e.g. give the client more time).
create or replace function public.esign_extend(p_id uuid, p_days int) returns timestamptz language plpgsql security definer set search_path = public as $$
declare v timestamptz;
begin
  if not public.has_perm('esign.send') then raise exception 'Not allowed'; end if;
  if p_days < 1 or p_days > 180 then raise exception 'Choose between 1 and 180 days.'; end if;
  update public.sign_envelopes set status = 'sent', expires_at = now() + make_interval(days => p_days), updated_at = now()
    where id = p_id and status in ('sent', 'expired') returning expires_at into v;
  if v is null then raise exception 'Only a waiting or expired document can be extended.'; end if;
  insert into public.sign_events (envelope_id, kind, detail, actor_id) values (p_id, 'extended', jsonb_build_object('until', v), auth.uid());
  return v;
end $$;
revoke all on function public.esign_extend(uuid, int) from public, anon;
grant execute on function public.esign_extend(uuid, int) to authenticated;

-- Daily: reminders to people who haven't signed, and expiry (in the esign function, which sends the emails).
select cron.unschedule('esign-daily') where exists (select 1 from cron.job where jobname = 'esign-daily');
select cron.schedule('esign-daily', '0 16 * * *', $$
  select net.http_post(
    url := 'https://bmzhcprthrocbqluxpwa.supabase.co/functions/v1/esign',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-alert-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'ircc_alert_secret')),
    body := '{"action":"cron"}'::jsonb, timeout_milliseconds := 60000)
$$);
