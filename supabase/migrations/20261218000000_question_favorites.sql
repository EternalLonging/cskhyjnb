-- Per-question favorites use the existing sync-code credential and server clock.
begin;

drop policy if exists quiz_favorite_select on public.study_progress;
create policy quiz_favorite_select
on public.study_progress for select to anon, authenticated
using (
  sync_key = (select public.quiz_request_sync_key())
  and left(sync_key, 2) <> '__'
  and deck_key like 'favorite:%'
);

drop policy if exists quiz_favorite_insert on public.study_progress;
create policy quiz_favorite_insert
on public.study_progress for insert to anon, authenticated
with check (
  sync_key = (select public.quiz_request_sync_key())
  and left(sync_key, 2) <> '__'
  and deck_key like 'favorite:%'
);

drop policy if exists quiz_favorite_update on public.study_progress;
create policy quiz_favorite_update
on public.study_progress for update to anon, authenticated
using (
  sync_key = (select public.quiz_request_sync_key())
  and left(sync_key, 2) <> '__'
  and deck_key like 'favorite:%'
)
with check (
  sync_key = (select public.quiz_request_sync_key())
  and left(sync_key, 2) <> '__'
  and deck_key like 'favorite:%'
);

commit;
