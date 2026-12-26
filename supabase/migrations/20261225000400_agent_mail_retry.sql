-- The first email check could not reach the AI (a library setting, now fixed): read those emails again
update public.agent_mail set status = 'new', skip_reason = null where status = 'failed';
