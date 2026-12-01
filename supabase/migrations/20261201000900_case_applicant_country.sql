-- Where the applicant lives now (a country, or "Canada (applying from inside Canada)"): the case form uses it to
-- suggest the responsible IRCC visa office from IRCC's list of visa offices outside Canada.
alter table public.cases add column if not exists applicant_country text;
