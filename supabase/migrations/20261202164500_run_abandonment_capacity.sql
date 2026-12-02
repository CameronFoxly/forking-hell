-- Preserve the existing dispatcher, prepaid work and grants; add a metered,
-- capability-authenticated exit before terminal/expiry rejection.
do $migration$
declare
  definition text:=pg_get_functiondef('public.fh_leaderboard_rpc(text,jsonb)'::regprocedure);
  operations text:=$old$if p_op in ('board','prepare','activate_claim','claim','renew','finish','publish') then$old$;
  limits text:=$old$    if controls.minute_requests>=controls.requests_per_minute or controls.month_requests>=controls.requests_per_month then$old$;
  authenticated text:=$old$  if r.status='revoked' then return jsonb_build_object('error','RUN_REVOKED'); end if;$old$;
  abandonment text:=$new$  if p_op='abandon' then
    if r.status in ('prepared','active') then
      update leaderboard_private.runs set status='revoked',expires_at=least(expires_at,t),renew_after=t,
        capability_revision=capability_revision+1,lease_epoch=lease_epoch+1,
        lease_head=null,pending_hash=null,
        review_after=greatest(review_after,t+make_interval(secs=>review_seconds))
        where id=r.id;
    end if;
    -- Completed/invalid/revoked runs are a no-op, including visible leaders.
    -- Never settle/refund abandoned work or delete accepted checkpoints/receipts.
    return jsonb_build_object('released',true);
  end if;
  -- Keep outstanding workers counted until they return or their original lease
  -- expires. A revoked worker can acknowledge departure, never commit or refund.
  if r.status='revoked' and p_op in ('activate_commit','activate_release','commit','reject','release') and
    r.lease_id=(p->'fence'->>'leaseId')::uuid and r.lease_epoch=(p->'fence'->>'epoch')::bigint+1 then
    update leaderboard_private.runs set lease_id=null,lease_until=null where id=r.id;
  end if;
$new$;
  controls leaderboard_private.service_controls;
begin
  if length(definition)-length(replace(definition,operations,''))<>length(operations) or
    length(definition)-length(replace(definition,limits,''))<>length(limits) or
    length(definition)-length(replace(definition,authenticated,''))<>length(authenticated) then
    raise exception 'Unexpected lifecycle dispatcher definition';
  end if;
  definition:=replace(definition,operations,
    $new$if p_op in ('board','prepare','activate_claim','claim','renew','finish','publish','abandon') then$new$);
  definition:=replace(definition,limits,
    $new$    if controls.month_requests>=controls.requests_per_month then
      return jsonb_build_object('error','SERVICE_BUDGET_EXHAUSTED');
    end if;
    if controls.minute_requests>=controls.requests_per_minute then$new$);
  definition:=replace(definition,authenticated,abandonment||authenticated);
  execute definition;

  select * into strict controls from leaderboard_private.service_controls where id for update;
  if controls.max_active<>2 or controls.max_prepared<>4 or controls.max_leases<>2 or
    controls.requests_per_minute<>120 or controls.requests_per_month<>100000 or
    controls.database_budget_bytes<>268435456 or controls.headroom_bytes<>100663296 or
    controls.reservation_bytes<>8388608 or controls.egress_limit_bytes<>2500000000 or
    controls.work_limit_units<>10000000 then
    raise exception 'Capacity settings changed; recheck the approved envelope';
  end if;
  if pg_database_size(current_database())+(10+controls.max_prepared)*controls.reservation_bytes+
    controls.headroom_bytes>controls.database_budget_bytes then
    raise exception 'Ten active slots do not fit existing database headroom';
  end if;
  update leaderboard_private.service_controls set max_active=10 where id;
  alter table leaderboard_private.service_controls alter column max_active set default 10;
end;
$migration$;
