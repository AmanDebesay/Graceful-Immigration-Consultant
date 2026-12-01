-- Interac e-Transfers detected from the auto-deposit notification emails.
-- Clients pay fees to payments@ (operating account) and retainers to clientfunds@ (client trust account).
-- The etransfer-inbox function reads the Interac emails in those mailboxes and lists each e-Transfer here, with
-- the account it went into (from the address it was sent to). Staff then issue the receipt in one click:
--   operating → income (an invoice is paid, or created and paid), trust → client money held in trust (not income).
-- Nothing is recorded in the books until someone checks it against the bank and clicks Issue receipt.

create table if not exists public.etransfers (
  id            uuid primary key default gen_random_uuid(),
  message_id    text not null unique,                 -- the Outlook message id (each email imported once)
  mailbox       text not null,                        -- the mailbox it was found in
  sent_to       text,                                 -- the e-Transfer address it was sent to (payments@ / clientfunds@)
  account       text check (account in ('operating', 'trust')),   -- null = couldn't tell, staff choose
  sender_name   text,
  amount        numeric(12,2),
  received_at   timestamptz not null,
  reference     text,                                 -- Interac reference number
  message       text,                                 -- the sender's message (often the invoice number)
  subject       text,
  contact_id    uuid references public.contacts(id) on delete set null,   -- suggested client
  invoice_id    uuid references public.invoices(id) on delete set null,   -- suggested invoice (number in the message)
  status        text not null default 'new' check (status in ('new', 'receipted', 'ignored')),
  payment_id    uuid references public.payments(id) on delete set null,
  trust_id      uuid references public.trust_transactions(id) on delete set null,
  handled_by    uuid references public.profiles(id) on delete set null,
  handled_at    timestamptz,
  note          text,
  created_at    timestamptz not null default now()
);
create unique index if not exists etransfers_reference_uq on public.etransfers (reference) where reference is not null;
create index if not exists etransfers_status_idx on public.etransfers (status, received_at desc);

alter table public.etransfers enable row level security;
drop policy if exists etransfers_select on public.etransfers;
create policy etransfers_select on public.etransfers for select to authenticated using (public.has_perm('finance.view'));
drop policy if exists etransfers_update on public.etransfers;
create policy etransfers_update on public.etransfers for update to authenticated using (public.has_perm('finance.manage')) with check (public.has_perm('finance.manage'));
grant select on public.etransfers to authenticated;
grant update (status, payment_id, trust_id, handled_by, handled_at, note, account, contact_id) on public.etransfers to authenticated;

-- Stamp who handled it.
create or replace function public._etransfer_before() returns trigger language plpgsql as $$
begin
  if new.status is distinct from old.status and new.status <> 'new' then
    new.handled_by := auth.uid(); new.handled_at := now();
  elsif new.status = 'new' then
    new.handled_by := null; new.handled_at := null;
  end if;
  return new;
end $$;
drop trigger if exists etransfer_before on public.etransfers;
create trigger etransfer_before before update on public.etransfers for each row execute function public._etransfer_before();

-- Which mailboxes to read (the addresses themselves are org_settings.pay_email = operating, trust_email = trust).
alter table public.integration_settings add column if not exists etransfer_mailboxes text[] not null
  default array['payments@gracefulimmigration.ca', 'clientfunds@gracefulimmigration.ca', 'info@gracefulimmigration.ca', 'aman.debesay@gracefulimmigration.ca'];
alter table public.integration_settings add column if not exists etransfer_checked_at timestamptz;
alter table public.integration_settings add column if not exists etransfer_errors jsonb;

-- Check the mailboxes every 15 minutes.
select cron.unschedule('etransfer-inbox') where exists (select 1 from cron.job where jobname = 'etransfer-inbox');
select cron.schedule('etransfer-inbox', '*/15 * * * *', $cron$
  select net.http_post(url := 'https://bmzhcprthrocbqluxpwa.supabase.co/functions/v1/etransfer-inbox',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-alert-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'ircc_alert_secret')),
    body := '{}'::jsonb, timeout_milliseconds := 60000)
$cron$);
