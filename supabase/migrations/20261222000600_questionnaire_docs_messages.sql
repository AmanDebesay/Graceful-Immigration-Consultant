-- Questionnaire links can also ask for documents (uploaded straight to the client's OneDrive folder) and carry a
-- message from the office (English plus a translation the staff member pastes) that the client can reply to.
alter table public.client_questionnaires
  add column if not exists message text,
  add column if not exists message_tr text,
  add column if not exists docs jsonb not null default '[]'::jsonb,   -- [{ item_id: checklist item or null, label }]
  add column if not exists files jsonb not null default '[]'::jsonb,  -- [{ req: index in docs, name, doc_id, at }]
  add column if not exists reply text;
