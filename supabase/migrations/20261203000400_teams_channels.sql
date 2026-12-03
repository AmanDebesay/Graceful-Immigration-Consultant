-- Teams alerts by channel. Each kind of alert goes to its own Teams channel (links saved in Settings → Integrations,
-- readable only with settings.manage and by the server; never in the code):
--   client    → "Client Agreements and Billing" (private): agreements, assessments, bookings, payments, portal, invoices
--   marketing → "Marketing and Social" (private): video script comments only; client information never goes here
--   general   → "Practice Hub alerts" (the existing link): everything else, and the fallback when a link is empty
alter table public.integration_settings add column if not exists teams_webhook_client text;
alter table public.integration_settings add column if not exists teams_webhook_marketing text;
alter table public.integration_settings drop constraint if exists integration_settings_teams_client_https;
alter table public.integration_settings add constraint integration_settings_teams_client_https
  check (teams_webhook_client is null or teams_webhook_client ~ '^https://');
alter table public.integration_settings drop constraint if exists integration_settings_teams_marketing_https;
alter table public.integration_settings add constraint integration_settings_teams_marketing_https
  check (teams_webhook_marketing is null or teams_webhook_marketing ~ '^https://');

-- The link for a channel; an empty Client or Marketing link, or any other channel name, gives the General link.
create or replace function public._teams_url(p_channel text) returns text language sql stable security definer set search_path = public as $$
  select nullif(coalesce(case p_channel when 'client' then nullif(teams_webhook_client, '') when 'marketing' then nullif(teams_webhook_marketing, '') end,
                         teams_webhook_url), '')
    from public.integration_settings where id = 1
$$;
revoke all on function public._teams_url(text) from public, anon, authenticated;

-- Script comments → Marketing; goal comments → General. Same card as before.
create or replace function public._discussion_notify() returns trigger language plpgsql security definer set search_path = public, net as $$
declare url text; who text; what text; link text; card jsonb;
begin
  if public.has_perm('staff.manage') then return null; end if;
  url := public._teams_url(case when new.entity = 'script' then 'marketing' else 'general' end);
  if coalesce(url, '') = '' then return null; end if;
  select coalesce(full_name, email) into who from public.profiles where id = new.author_id;
  if new.entity = 'goal' then
    select 'goal “' || title || '”', 'https://gracefulimmigration.ca/app/#/goals?u=' || user_id || '&c=' || id into what, link from public.staff_goals where id = new.entity_id;
  else
    select 'video script ' || number || ' “' || title || '”', 'https://gracefulimmigration.ca/app/#/scripts/' || id into what, link from public.video_scripts where id = new.entity_id;
  end if;
  card := jsonb_build_object('type', 'AdaptiveCard', '$schema', 'http://adaptivecards.io/schemas/adaptive-card.json', 'version', '1.4',
    'body', jsonb_build_array(
      jsonb_build_object('type', 'TextBlock', 'weight', 'Bolder', 'size', 'Medium', 'wrap', true, 'color', case when new.kind = 'question' then 'Attention' else 'Default' end,
        'text', case when new.kind = 'question' then '❓ ' || coalesce(who, 'A team member') || ' asked a question' else '💬 ' || coalesce(who, 'A team member') || ' commented' end),
      jsonb_build_object('type', 'TextBlock', 'wrap', true, 'spacing', 'Small', 'text', 'On the ' || coalesce(what, new.entity) || ':'),
      jsonb_build_object('type', 'TextBlock', 'wrap', true, 'text', left(new.body, 600))),
    'actions', jsonb_build_array(jsonb_build_object('type', 'Action.OpenUrl', 'title', 'Open in Practice Hub', 'url', coalesce(link, 'https://gracefulimmigration.ca/app/'))));
  perform net.http_post(url := url, body := jsonb_build_object('type', 'message', 'attachments', jsonb_build_array(jsonb_build_object('contentType', 'application/vnd.microsoft.card.adaptive', 'content', card))),
    headers := '{"Content-Type": "application/json"}'::jsonb);
  return null;
exception when others then return null;  -- a failed alert never blocks the comment
end $$;
revoke all on function public._discussion_notify() from public, anon, authenticated;

-- Contractor invoices → Client Agreements and Billing (amounts stay in the private channel). Same card as before.
create or replace function public._ci_notify() returns trigger language plpgsql security definer set search_path = public, net as $$
declare who text; amt text; url text; card jsonb; o record;
begin
  select coalesce(full_name, email) into who from public.profiles where id = new.profile_id;
  amt := to_char(new.total, 'FM999,999,990.00') || ' ' || new.currency;
  if tg_op = 'INSERT' or (new.status = 'submitted' and old.status = 'rejected') then
    for o in select id from public.profiles where role = 'owner' and active and id <> new.profile_id loop
      perform public._notify(o.id, 'invoice', coalesce(who, 'A contractor') || ' sent invoice ' || new.invoice_no, amt, '#/contractor-invoices?i=' || new.id);
    end loop;
    url := public._teams_url('client');
    if coalesce(url, '') <> '' then
      card := jsonb_build_object('type', 'AdaptiveCard', '$schema', 'http://adaptivecards.io/schemas/adaptive-card.json', 'version', '1.4',
        'body', jsonb_build_array(
          jsonb_build_object('type', 'TextBlock', 'weight', 'Bolder', 'size', 'Medium', 'wrap', true, 'text', '🧾 ' || coalesce(who, 'A contractor') || ' sent an invoice'),
          jsonb_build_object('type', 'TextBlock', 'wrap', true, 'text', 'Invoice ' || new.invoice_no || ' · ' || amt || coalesce(' · ' || to_char(new.period_start, 'Mon DD') || '–' || to_char(new.period_end, 'Mon DD, YYYY'), ''))),
        'actions', jsonb_build_array(jsonb_build_object('type', 'Action.OpenUrl', 'title', 'Review in Practice Hub', 'url', 'https://gracefulimmigration.ca/app/#/contractor-invoices?i=' || new.id)));
      begin
        perform net.http_post(url := url, body := jsonb_build_object('type', 'message', 'attachments', jsonb_build_array(jsonb_build_object('contentType', 'application/vnd.microsoft.card.adaptive', 'content', card))),
          headers := '{"Content-Type": "application/json"}'::jsonb);
      exception when others then null; end;
    end if;
  elsif new.status is distinct from old.status and new.status in ('approved', 'rejected', 'paid') then
    perform public._notify(new.profile_id, 'invoice',
      'Invoice ' || new.invoice_no || case new.status when 'approved' then ' was approved' when 'rejected' then ' needs changes' else ' was paid' end,
      case when new.status = 'rejected' then coalesce(new.review_note, 'Open it to see what to change.')
           when new.status = 'paid' then amt || coalesce(' · paid ' || to_char(new.paid_on, 'Mon DD, YYYY'), '') || coalesce(' · ' || new.paid_method, '')
           else amt || ' · payment is on its way' end,
      '#/my-invoices?i=' || new.id);
  end if;
  return null;
end $$;
