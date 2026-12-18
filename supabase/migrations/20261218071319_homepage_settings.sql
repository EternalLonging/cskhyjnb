-- Each homepage preference follows the existing sync-code ownership boundary.
begin;

drop policy if exists quiz_settings_select on public.study_progress;
create policy quiz_settings_select
on public.study_progress for select to anon, authenticated
using (
  sync_key = (select public.quiz_request_sync_key())
  and left(sync_key, 2) <> '__'
  and deck_key like 'settings:%'
);

drop policy if exists quiz_settings_insert on public.study_progress;
create policy quiz_settings_insert
on public.study_progress for insert to anon, authenticated
with check (
  sync_key = (select public.quiz_request_sync_key())
  and left(sync_key, 2) <> '__'
  and deck_key like 'settings:%'
);

drop policy if exists quiz_settings_update on public.study_progress;
create policy quiz_settings_update
on public.study_progress for update to anon, authenticated
using (
  sync_key = (select public.quiz_request_sync_key())
  and left(sync_key, 2) <> '__'
  and deck_key like 'settings:%'
)
with check (
  sync_key = (select public.quiz_request_sync_key())
  and left(sync_key, 2) <> '__'
  and deck_key like 'settings:%'
);

commit;
