-- Case page: custom stages the RCIC adds to the case timeline (e.g. "AOR received", "Biometrics done"), who is who on
-- the application (when the main contact is the sponsor and the applicant is joined to the file), and a switch to fold
-- the Application information panel away (e.g. the application was already submitted before the file was opened here).
alter table public.cases
  add column if not exists milestones jsonb not null default '[]'::jsonb,
  add column if not exists app_roles jsonb not null default '{}'::jsonb,
  add column if not exists app_info_hidden boolean not null default false;

comment on column public.cases.milestones is 'Custom stages: [{id, label, after (case status it follows), date, done}]';
comment on column public.cases.app_roles is 'Who is who on the application: {contact_id: applicant | sponsor | family | none}';
