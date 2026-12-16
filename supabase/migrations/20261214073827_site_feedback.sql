begin;

create schema if not exists quiz_feedback_private;
revoke all on schema quiz_feedback_private from public, anon, authenticated;
grant usage on schema quiz_feedback_private to anon, authenticated;

create table quiz_feedback_private.feedback (
  id bigint generated always as identity primary key,
  request_id uuid not null unique,
  title text not null check (char_length(title) between 1 and 120 and title ~ '[^[:space:]]'),
  body text not null check (char_length(body) between 1 and 5000 and body ~ '[^[:space:]]'),
  created_at timestamptz not null default now()
);
alter table quiz_feedback_private.feedback enable row level security;
revoke all on table quiz_feedback_private.feedback from public, anon, authenticated;

create function quiz_feedback_private.submit_feedback(p_request_id uuid, p_title text, p_body text)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into quiz_feedback_private.feedback (request_id, title, body)
  values (p_request_id, btrim(p_title), btrim(p_body))
  on conflict (request_id) do nothing;
$$;

create function quiz_feedback_private.list_feedback(p_admin_password text, p_before_id bigint)
returns table (id bigint, title text, body text, created_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if public.quiz_admin_password_matches(p_admin_password) is not true then
    raise exception 'Invalid admin credential' using errcode = '42501';
  end if;
  -- The legacy default is shipped in config.js and cannot protect private feedback.
  if p_admin_password = 'fengxingadmin' then
    raise exception 'Change the default admin password before viewing feedback' using errcode = '22023';
  end if;

  return query
  select f.id, f.title, f.body, f.created_at
  from quiz_feedback_private.feedback as f
  where p_before_id is null or f.id < p_before_id
  order by f.id desc
  limit 21;
end;
$$;

create function public.submit_site_feedback(p_request_id uuid, p_title text, p_body text)
returns void
language sql
security invoker
set search_path = ''
as $$
  select quiz_feedback_private.submit_feedback(p_request_id, p_title, p_body);
$$;

create function public.admin_list_site_feedback(p_admin_password text, p_before_id bigint default null)
returns table (id bigint, title text, body text, created_at timestamptz)
language sql
stable
security invoker
set search_path = ''
as $$
  select * from quiz_feedback_private.list_feedback(p_admin_password, p_before_id)
  order by id desc;
$$;

revoke execute on function quiz_feedback_private.submit_feedback(uuid, text, text),
  quiz_feedback_private.list_feedback(text, bigint), public.submit_site_feedback(uuid, text, text),
  public.admin_list_site_feedback(text, bigint) from public, anon, authenticated;
grant execute on function quiz_feedback_private.submit_feedback(uuid, text, text),
  quiz_feedback_private.list_feedback(text, bigint), public.submit_site_feedback(uuid, text, text),
  public.admin_list_site_feedback(text, bigint) to anon, authenticated;

notify pgrst, 'reload schema';
commit;
