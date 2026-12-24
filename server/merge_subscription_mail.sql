-- Apply only on the trusted server's database after approval. No new client grants.
begin;
create or replace function public.merge_subscription_mail(owner_id uuid, events jsonb)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare
  old_events jsonb;
  merged jsonb;
begin
  if events is null or jsonb_typeof(events) <> 'object' then
    raise exception 'Invalid events';
  end if;
  if exists (select 1 from jsonb_each(events) e
    where e.key !~ '^[a-f0-9]{64}$' or jsonb_typeof(e.value) <> 'object'
      or not (e.value ?& array['key','observedOn','status'])
      or (e.value - array['key','observedOn','status','endDate','plan']) <> '{}'::jsonb
      or coalesce(e.value->>'status','') not in ('canceled','review')
      or coalesce(e.value->>'observedOn','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$') then
    raise exception 'Invalid event';
  end if;
  select coalesce(payload->'subscriptionMail','{}'::jsonb) into old_events
    from public.finance_feed where user_id = owner_id for update;
  if not found then return false; end if;
  if jsonb_typeof(old_events) <> 'object' then raise exception 'Invalid feed'; end if;
  merged := old_events || events;
  if old_events is distinct from merged then
    update public.finance_feed set payload = jsonb_set(payload,'{subscriptionMail}',merged),
      updated_at = clock_timestamp() where user_id = owner_id;
  end if;
  return true;
end $$;
revoke all on function public.merge_subscription_mail(uuid,jsonb) from public, anon, authenticated;
grant execute on function public.merge_subscription_mail(uuid,jsonb) to service_role;
commit;
