-- Emails the AI service declined because of our wording (now changed) are read again
update public.agent_mail set status = 'new', skip_reason = null where status = 'failed';
