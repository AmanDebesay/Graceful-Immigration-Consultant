-- First reading of the public laws and IRCC pages now, instead of waiting for tonight
select net.http_post(url := 'https://bmzhcprthrocbqluxpwa.supabase.co/functions/v1/agent',
  headers := jsonb_build_object('Content-Type', 'application/json', 'x-alert-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'ircc_alert_secret')),
  body := '{"action":"library"}'::jsonb, timeout_milliseconds := 30000);
