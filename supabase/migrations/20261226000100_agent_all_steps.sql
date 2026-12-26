-- AI Agent steps 3 to 6 (owner only, every action approved one by one):
--   3 new clients and money: e-Transfers without a receipt, invoices ready to bill, invoices payable from trust, open a case, case updates
--   4 first drafts of submission letters · 5 morning brief and the public library (laws and IRCC pages) · 6 client folders in Outlook
alter table public.agent_proposals drop constraint if exists agent_proposals_kind_check;
alter table public.agent_proposals add constraint agent_proposals_kind_check check (kind in ('task', 'deadline', 'note', 'case_update', 'milestone', 'new_client',
  'open_case', 'email_reply', 'file_email', 'save_document', 'record_payment', 'invoice', 'trust_payment', 'journal', 'draft', 'request_docs', 'other'));
-- expired: no longer needed (you already did it somewhere else); it leaves the waiting list by itself, nothing is carried out
alter table public.agent_proposals drop constraint if exists agent_proposals_status_check;
alter table public.agent_proposals add constraint agent_proposals_status_check check (status in ('pending', 'approved', 'done', 'rejected', 'failed', 'expired'));
-- One proposal per payment / charge / invoice, ever: two runs at the same time can't propose the same money twice
create unique index if not exists agent_proposals_key on public.agent_proposals ((payload->>'key')) where payload->>'key' is not null;

alter table public.agent_mail add column if not exists answered_at timestamptz;   -- a reply was sent from Outlook or the Hub
alter table public.agent_mail add column if not exists moved_to text;             -- the client folder in Outlook it was moved to

-- Public library: the text of laws and IRCC pages, read every night. Public pages only: nothing about clients is ever sent or stored here.
create table if not exists public.agent_library (
  key         text primary key,
  title       text not null,
  url         text not null,
  topic       text not null default '',
  body        text not null default '',
  hash        text not null default '',
  as_of       text,                          -- the source's own "current to" date, when it gives one
  checked_at  timestamptz,
  changed_at  timestamptz,                   -- last time the text changed after the first reading
  change_note text,                          -- what changed, in plain words
  error       text
);
alter table public.agent_library enable row level security;
drop policy if exists agent_library_owner_select on public.agent_library;
create policy agent_library_owner_select on public.agent_library for select to authenticated using (public.my_role() = 'owner');
drop policy if exists mfa_required on public.agent_library;
create policy mfa_required on public.agent_library as restrictive for all to authenticated using (public.mfa_ok()) with check (public.mfa_ok());

-- The 7 a.m. reminder becomes the agent's morning brief: what waits for approval, emails to answer, files with red flags, changed rules
create or replace function public.agent_flags_reminder() returns void language plpgsql security definer set search_path = public as $$
declare v_owner uuid := public._owner_id(); s public.agent_settings; parts text[] := '{}'; c int; v_names text;
begin
  if extract(hour from now() at time zone 'America/Edmonton') <> 7 then return; end if;
  select * into s from public.agent_settings where id = 1;
  if v_owner is null or not coalesce(s.enabled, false) then return; end if;
  select count(*) into c from public.agent_proposals where status = 'pending';
  if c > 0 then parts := parts || format('%s waiting for your approval', c); end if;
  if s.can_email then
    select count(*) into c from public.agent_mail where flag in ('reply', 'deadline') and answered_at is null and received_at > now() - interval '7 days' and status = 'reviewed';
    if c > 0 then parts := parts || format('%s email%s to answer', c, case when c > 1 then 's' else '' end); end if;
  end if;
  if s.can_money and s.can_cases then
    select count(*), string_agg(client, ', ' order by n desc) filter (where rn <= 3) into c, v_names
      from (select x.client, r.n, row_number() over (order by r.n desc) rn from public._client_flags(null) x
        cross join lateral (select count(*) n from jsonb_array_elements(x.flags) e where e->>'level' = 'red') r where r.n > 0) q;
    if c > 0 then parts := parts || format('%s file%s with red flags (%s%s)', c, case when c > 1 then 's' else '' end, v_names, case when c > 3 then '…' else '' end); end if;
  end if;
  select count(*) into c from public.agent_library where changed_at > now() - interval '26 hours';
  if c > 0 then parts := parts || format('%s law or IRCC page%s changed', c, case when c > 1 then 's' else '' end); end if;
  if array_length(parts, 1) > 0 then
    perform public._notify(v_owner, 'invoice', 'AI Agent: your morning brief', array_to_string(parts, ' · '), '#/agent');
  end if;
end $$;
revoke all on function public.agent_flags_reminder() from public, anon, authenticated;

select cron.schedule('agent-library', '35 8 * * *', $c$
  select net.http_post(url := 'https://bmzhcprthrocbqluxpwa.supabase.co/functions/v1/agent',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-alert-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'ircc_alert_secret')),
    body := '{"action":"library"}'::jsonb, timeout_milliseconds := 30000)
$c$);
