-- Client journey: the steps of a client's file (intake → agreements → advice → retainer → payment → case → forms → letter →
-- submission → decision) are worked out from the records; a step that doesn't apply can be skipped with a reason, kept here.
-- { "<step>": { "reason": "...", "note": "...", "by": "<profile id>", "at": "<timestamp>" } }
alter table public.contacts add column if not exists journey_skips jsonb not null default '{}'::jsonb;
