-- "Move earned fees from trust" reminders: check every hour instead of once a day at 7 a.m. Alberta, so a consultation
-- paid by card at booking shows on the Command centre (Earned fees) within the hour after it ends, not the next morning.
-- trust_reminder_sweep() is safe to repeat: one task per consultation or milestone (auto_key), and it only notifies once.
select cron.unschedule('trust-reminders') where exists (select 1 from cron.job where jobname = 'trust-reminders');
select cron.schedule('trust-reminders', '20 * * * *', $$select public.trust_reminder_sweep()$$);
