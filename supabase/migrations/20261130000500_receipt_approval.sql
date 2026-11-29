-- Receipts for online card payments (website consultation bookings and invoices paid by card) are prepared
-- automatically and wait for the owner's OK: the owner checks the receipt and clicks Confirm & send, which emails
-- the client a formal email with the PDF receipt attached. Nothing is sent without that click.
alter table public.payments add column if not exists receipt_pending boolean not null default false;
create index if not exists payments_receipt_pending on public.payments (receipt_pending) where receipt_pending;

-- A new online payment → its receipt waits for approval.
create or replace function public._receipt_pending_on_stripe() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.payment_id is not null then
    update public.payments set receipt_pending = true where id = new.payment_id and receipt_sent_at is null and not voided;
  end if;
  return null;
end $$;
drop trigger if exists stripe_payments_receipt on public.stripe_payments;
create trigger stripe_payments_receipt after insert on public.stripe_payments for each row execute function public._receipt_pending_on_stripe();

-- Once the receipt is sent (or the payment voided), it no longer waits.
create or replace function public._receipt_pending_clear() returns trigger language plpgsql as $$
begin
  if new.receipt_sent_at is not null or new.voided then new.receipt_pending := false; end if;
  return new;
end $$;
drop trigger if exists payments_receipt_clear on public.payments;
create trigger payments_receipt_clear before update on public.payments for each row execute function public._receipt_pending_clear();

-- "Don't send": remove it from the waiting list (the receipt stays available to send later).
create or replace function public.receipt_skip(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.has_perm('finance.manage') then raise exception 'Not allowed'; end if;
  update public.payments set receipt_pending = false where id = p_id;
  perform public.log_audit('receipt_not_sent', 'payment', p_id::text, '{}'::jsonb);
end $$;
revoke all on function public.receipt_skip(uuid) from public, anon;
grant execute on function public.receipt_skip(uuid) to authenticated;
revoke all on function public._receipt_pending_on_stripe(), public._receipt_pending_clear() from public, anon, authenticated;

-- Online payments from the last 14 days whose receipt was never sent join the waiting list now.
update public.payments p set receipt_pending = true
  from public.stripe_payments s
 where s.payment_id = p.id and p.receipt_sent_at is null and not p.voided and p.created_at > now() - interval '14 days';

notify pgrst, 'reload schema';
