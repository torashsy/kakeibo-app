-- Disposable empty PostgreSQL only. Fixtures, never run against a linked project.
create role anon;
create role authenticated;
create role service_role;
create table public.finance_feed(user_id uuid primary key, payload jsonb not null,
  updated_at timestamptz not null default clock_timestamp());
grant select, update on public.finance_feed to service_role;
insert into public.finance_feed(user_id,payload) values
 ('00000000-0000-4000-8000-000000000001','{"version":1,"observations":{"x":1}}'),
 ('00000000-0000-4000-8000-000000000002','{"version":1}');
-- INCLUDE_MIGRATION
set role service_role;
do $$
declare
  owner_id uuid := '00000000-0000-4000-8000-000000000001';
  event jsonb := '{"key":"動画プラン|直接","observedOn":"2026-12-02","status":"canceled","endDate":"2026-12-07"}';
  input_events jsonb := jsonb_build_object(repeat('a',64),event);
  stamp timestamptz;
begin
  assert not has_function_privilege('authenticated','public.merge_subscription_mail(uuid,jsonb)','execute');
  assert not has_function_privilege('anon','public.merge_subscription_mail(uuid,jsonb)','execute');
  assert not public.merge_subscription_mail('00000000-0000-4000-8000-000000000003',input_events);
  assert public.merge_subscription_mail(owner_id,input_events);
  select updated_at into stamp from public.finance_feed where user_id=owner_id;
  assert public.merge_subscription_mail(owner_id,input_events);
  assert (select updated_at=stamp from public.finance_feed where user_id=owner_id);
  assert public.merge_subscription_mail(owner_id,jsonb_build_object(repeat('b',64),event));
  assert (select payload->'subscriptionMail' = input_events || jsonb_build_object(repeat('b',64),event)
          and payload->'observations'='{"x":1}'::jsonb from public.finance_feed where user_id=owner_id);
  assert (select payload='{"version":1}'::jsonb from public.finance_feed where user_id<>owner_id);
  begin
    perform public.merge_subscription_mail(owner_id,jsonb_build_object(repeat('c',64),event||'{"body":"x"}'));
    assert false;
  exception when raise_exception then null;
  end;
end $$;
reset role;
