-- Assess case: files attached to an assessment are kept (private, owner only) so the AI can read them on every turn of the
-- conversation, not only the turn they were added. They are deleted with the assessment.
insert into storage.buckets (id, name, public, file_size_limit)
values ('assessments', 'assessments', false, 26214400)
on conflict (id) do nothing;

drop policy if exists assessments_files_owner on storage.objects;
create policy assessments_files_owner on storage.objects for all to authenticated
  using (bucket_id = 'assessments' and public.my_role() = 'owner')
  with check (bucket_id = 'assessments' and public.my_role() = 'owner');
