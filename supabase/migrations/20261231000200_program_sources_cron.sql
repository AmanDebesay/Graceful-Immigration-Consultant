-- Every night: read the official IRCC pages behind the program lists (after the law library)
select cron.schedule('agent-sources', '50 8 * * *', $c$
  select net.http_post(url := 'https://bmzhcprthrocbqluxpwa.supabase.co/functions/v1/agent',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-alert-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'ircc_alert_secret')),
    body := '{"action":"sources"}'::jsonb, timeout_milliseconds := 30000)
$c$);
-- and once now, so the pages are there from the first day
select net.http_post(url := 'https://bmzhcprthrocbqluxpwa.supabase.co/functions/v1/agent',
  headers := jsonb_build_object('Content-Type', 'application/json', 'x-alert-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'ircc_alert_secret')),
  body := '{"action":"sources"}'::jsonb, timeout_milliseconds := 30000);
