alter table leaderboard_private.service_controls drop column quota_verified_until;
alter table leaderboard_private.service_controls
  add column egress_limit_bytes bigint not null default 2500000000 check (egress_limit_bytes between 1 and 2500000000),
  add column work_limit_units bigint not null default 10000000 check (work_limit_units between 1 and 100000000),
  add column budget_month timestamptz not null default date_trunc('month',clock_timestamp(),'UTC'),
  add column egress_used_bytes bigint not null default 250000000 check (egress_used_bytes between 0 and 5000000000),
  add column work_used_units bigint not null default 0 check (work_used_units between 0 and 200000000);

create table leaderboard_private.budget_charges (
  id uuid primary key default gen_random_uuid(),
  period_start timestamptz not null,
  charged_at timestamptz not null,
  egress_bytes bigint not null check (egress_bytes between 0 and 100000000),
  work_units bigint not null check (work_units between 0 and 1000000),
  run_id uuid,
  lease_id uuid unique,
  output_reserved_bytes bigint not null default 0 check (output_reserved_bytes in (0,36000000)),
  settled boolean not null default false,
  check ((lease_id is null and run_id is null and output_reserved_bytes=0) or
    (lease_id is not null and run_id is not null and output_reserved_bytes=36000000))
);
create index fh_budget_charge_time on leaderboard_private.budget_charges(charged_at);
alter table leaderboard_private.budget_charges owner to fh_leaderboard_owner;
alter table leaderboard_private.budget_charges enable row level security;
revoke all on leaderboard_private.budget_charges from public, anon, authenticated, service_role;

-- A zero charge synchronizes the period without denying already prepaid commits.
create function leaderboard_private.charge_budget(p_bytes bigint,p_work bigint,
  p_run uuid default null,p_lease uuid default null) returns boolean
language plpgsql security definer set search_path = '' as $$
declare c leaderboard_private.service_controls; t timestamptz; period timestamptz; carry_bytes bigint; carry_work bigint;
begin
  if p_bytes is null or p_work is null or p_bytes not between 0 and 100000000 or p_work not between 0 and 1000000 or
    (p_run is null)<>(p_lease is null) or (p_lease is not null and p_bytes<36000000)
    then raise exception 'Invalid budget charge' using errcode='22023'; end if;
  select * into c from leaderboard_private.service_controls where id for update;
  t:=clock_timestamp(); period:=date_trunc('month',t,'UTC');
  if period<c.budget_month then return false; end if;
  if period>c.budget_month then
    select coalesce(sum(egress_bytes),0),coalesce(sum(work_units),0) into carry_bytes,carry_work
      from leaderboard_private.budget_charges where charged_at>=t-interval '1 hour' and period_start<period;
    update leaderboard_private.service_controls
      set budget_month=period,egress_used_bytes=250000000+carry_bytes,work_used_units=carry_work
      where id returning * into c;
  end if;
  delete from leaderboard_private.budget_charges where id in
    (select id from leaderboard_private.budget_charges where charged_at<t-interval '1 hour'
      order by charged_at,id limit 256);
  if p_bytes=0 and p_work=0 then return true; end if;
  if p_bytes>c.egress_limit_bytes-c.egress_used_bytes or p_work>c.work_limit_units-c.work_used_units then return false; end if;
  insert into leaderboard_private.budget_charges(period_start,charged_at,egress_bytes,work_units,run_id,lease_id,output_reserved_bytes)
    values(period,t,p_bytes,p_work,p_run,p_lease,case when p_lease is null then 0 else 36000000 end);
  update leaderboard_private.service_controls
    set egress_used_bytes=egress_used_bytes+p_bytes,work_used_units=work_used_units+p_work where id;
  return true;
end;
$$;

-- Only a successful fenced commit may settle once. Failed/abandoned and
-- cross-period reservations keep their full charge, including output allowance.
create function leaderboard_private.settle_budget(p_run uuid,p_lease uuid,p_output_bytes bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare c leaderboard_private.service_controls; charge leaderboard_private.budget_charges; refund bigint;
begin
  if p_output_bytes is null or p_output_bytes not between 1 and 18000000
    then raise exception 'Invalid checkpoint envelope' using errcode='P0B02'; end if;
  if not leaderboard_private.charge_budget(0,0)
    then raise exception 'Budget clock moved backwards' using errcode='P0B01'; end if;
  select * into c from leaderboard_private.service_controls where id for update;
  select * into charge from leaderboard_private.budget_charges
    where run_id=p_run and lease_id=p_lease and not settled for update;
  if not found then raise exception 'Missing unsettled reservation' using errcode='P0B03'; end if;
  if charge.period_start=c.budget_month then
    refund:=charge.output_reserved_bytes-2*p_output_bytes;
    update leaderboard_private.service_controls set egress_used_bytes=egress_used_bytes-refund where id;
    update leaderboard_private.budget_charges set egress_bytes=egress_bytes-refund,settled=true where id=charge.id;
  else
    update leaderboard_private.budget_charges set settled=true where id=charge.id;
  end if;
end;
$$;
alter function leaderboard_private.charge_budget(bigint,bigint,uuid,uuid) owner to fh_leaderboard_owner;
alter function leaderboard_private.settle_budget(uuid,uuid,bigint) owner to fh_leaderboard_owner;
revoke all on function leaderboard_private.charge_budget(bigint,bigint,uuid,uuid) from public, anon, authenticated, service_role;
revoke all on function leaderboard_private.settle_budget(uuid,uuid,bigint) from public, anon, authenticated, service_role;

create or replace function public.fh_leaderboard_rpc(p_op text,p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  controls leaderboard_private.service_controls;
  b leaderboard_private.boards; r leaderboard_private.runs; c leaderboard_private.chunks;
  t timestamptz; result jsonb; live integer; allocated bigint; decoded integer; base_bytes bigint; reserved_lease uuid;
begin
  if not leaderboard_private.charge_budget(0,0) then return jsonb_build_object('error','SERVICE_BUDGET_EXHAUSTED'); end if;
  select * into controls from leaderboard_private.service_controls where id for update;
  select * into b from leaderboard_private.boards where id=p->>'board' for update;
  if not found or b.audience='diagnostic' then return jsonb_build_object('error','SERVICE_UNAVAILABLE'); end if;
  t:=clock_timestamp();
  if p_op in ('board','prepare','activate_claim','claim','renew','finish','publish') then
    if controls.minute_start<>date_trunc('minute',t) then controls.minute_start:=date_trunc('minute',t); controls.minute_requests:=0; end if;
    if controls.month_start<>date_trunc('month',t,'UTC') then controls.month_start:=date_trunc('month',t,'UTC'); controls.month_requests:=0; end if;
    if controls.minute_requests>=controls.requests_per_minute or controls.month_requests>=controls.requests_per_month then
      return jsonb_build_object('error','RATE_LIMITED');
    end if;
    update leaderboard_private.service_controls set minute_start=controls.minute_start,minute_requests=controls.minute_requests+1,
      month_start=controls.month_start,month_requests=controls.month_requests+1 where id;
    base_bytes:=32768;
    if p_op='claim' then
      if coalesce(octet_length(p->>'body'),0) not between 1 and 65536 then return jsonb_build_object('error','BAD_REQUEST'); end if;
      base_bytes:=base_bytes+2*octet_length(p->>'body');
    end if;
    if not leaderboard_private.charge_budget(base_bytes,0) then return jsonb_build_object('error','SERVICE_BUDGET_EXHAUSTED'); end if;
  end if;
  if p_op='board' then
    select coalesce(jsonb_agg(jsonb_build_object('nickname',e.nickname,'aiCredits',e.score)
      order by e.score desc,e.completion_order,e.run_id),'[]'::jsonb) into result
      from (select * from leaderboard_private.entries where board_id=b.id and visible
        order by score desc,completion_order,run_id limit 10) e;
    return jsonb_build_object('boardId',b.id,'ruleset',b.ruleset,'boardRevision',b.revision::text,'updatedAt',b.updated_at,'rows',result);
  end if;
  if p_op='prepare' then
    if exists(select 1 from leaderboard_private.prepare_keys where board_id=b.id and digest=p->>'keyDigest' and expires_at>t) then
      return jsonb_build_object('error','PREPARE_ALREADY_ISSUED');
    end if;
    if p->>'ruleset' is distinct from b.ruleset then return jsonb_build_object('error','RULESET_MISMATCH'); end if;
    if not b.public_admission or not b.verification or not b.publication then
      return jsonb_build_object('error','SERVICE_UNAVAILABLE');
    end if;
    select count(*) into live from leaderboard_private.runs where status in ('prepared','active') and expires_at>t;
    allocated:=pg_database_size(current_database());
    if (select count(*) from leaderboard_private.runs where status='prepared' and expires_at>t)>=controls.max_prepared or
      allocated+(live+1)*controls.reservation_bytes+controls.headroom_bytes>controls.database_budget_bytes then
      return jsonb_build_object('error','ADMISSION_BUSY');
    end if;
    insert into leaderboard_private.prepare_keys(board_id,digest,expires_at) values(b.id,p->>'keyDigest',t+interval '1 day')
      on conflict(board_id,digest) do update set expires_at=excluded.expires_at;
    insert into leaderboard_private.runs(id,board_id,ruleset,seed,token_digest,status,activated_at,expires_at,renew_after,
      active_seconds,publication_seconds,review_seconds,checkpoint)
      values((p->>'id')::uuid,b.id,b.ruleset,(p->>'seed')::bigint,p->>'digest','prepared',null,
        t+make_interval(secs=>controls.prepared_seconds),t,controls.active_seconds,controls.publication_seconds,controls.review_seconds,null)
      returning * into r;
    return leaderboard_private.response(r)||jsonb_build_object('seed',r.seed,'runId',r.id,'ruleset',r.ruleset,
      'limits',jsonb_build_object('revision','1','chunkTicks',600,'chunkCommands',1024,'chunkBytes',65536,
        'checkpointBytes',8388608,'queuedChunks',4,'preparedSeconds',controls.prepared_seconds,
        'activeSeconds',r.active_seconds,'publicationSeconds',r.publication_seconds));
  end if;
  select * into r from leaderboard_private.runs where id=(p->>'id')::uuid and board_id=b.id for update;
  t:=clock_timestamp();
  if not found or r.token_digest is distinct from p->>'digest' then return jsonb_build_object('error','INVALID_CAPABILITY'); end if;
  if r.status='revoked' then return jsonb_build_object('error','RUN_REVOKED'); end if;
  if r.expires_at<=t then return jsonb_build_object('error','RUN_EXPIRED'); end if;
  if p_op='activate_claim' and r.activated_at is not null then return leaderboard_private.response(r); end if;
  if p_op='claim' then
    select * into c from leaderboard_private.chunks where run_id=r.id and sequence=(p->>'sequence')::bigint for update;
    if found and c.fingerprint is distinct from p->>'fingerprint' then return jsonb_build_object('error','SEQUENCE_CONFLICT'); end if;
    if c.receipt is not null then return leaderboard_private.response(r)||jsonb_build_object('receipt',c.receipt); end if;
    if (p->>'sequence')::bigint<r.next_sequence then return jsonb_build_object('error','RECEIPT_UNAVAILABLE'); end if;
  end if;
  if p_op in ('activate_claim','claim') then
    if not b.verification then return jsonb_build_object('error','SERVICE_UNAVAILABLE'); end if;
    if pg_database_size(current_database())+controls.headroom_bytes>controls.database_budget_bytes then
      return jsonb_build_object('error','VERIFIER_CAPACITY');
    end if;
    if (select count(*) from leaderboard_private.runs where lease_until>t)>=controls.max_leases then
      return jsonb_build_object('error','VERIFICATION_BUSY');
    end if;
  end if;
  if p_op='activate_claim' then
    if r.status<>'prepared' then return jsonb_build_object('error','RUN_STATE'); end if;
    if r.lease_until>t then return jsonb_build_object('error','VERIFICATION_BUSY'); end if;
    if (select count(*) from leaderboard_private.runs where expires_at>t and
      (status='active' or (status='prepared' and lease_until>t)))>=controls.max_active then
      return jsonb_build_object('error','ADMISSION_BUSY');
    end if;
    begin
      update leaderboard_private.runs set lease_id=gen_random_uuid(),lease_epoch=lease_epoch+1,
        lease_until=least(t+interval '10 seconds',expires_at),lease_head=leaderboard_private.head(r),pending_hash='activate'
        where id=r.id returning * into r;
      if not leaderboard_private.charge_budget(36262144,600,r.id,r.lease_id)
        then raise exception 'Budget exhausted' using errcode='P0B01'; end if;
      return leaderboard_private.response(r)||jsonb_build_object('seed',r.seed,
        'fence',jsonb_build_object('leaseId',r.lease_id,'epoch',r.lease_epoch,'head',r.lease_head,'fingerprint',r.pending_hash));
    exception when sqlstate 'P0B01' then return jsonb_build_object('error','SERVICE_BUDGET_EXHAUSTED');
    end;
  elsif p_op in ('activate_commit','activate_release') then
    if not b.verification or r.status<>'prepared' or r.lease_id is distinct from (p->'fence'->>'leaseId')::uuid or
      r.lease_epoch is distinct from (p->'fence'->>'epoch')::bigint or r.lease_until is null or r.lease_until<=t or
      r.lease_head is distinct from p->'fence'->'head' or r.lease_head is distinct from leaderboard_private.head(r) or
      r.pending_hash is distinct from p->'fence'->>'fingerprint' then return jsonb_build_object('error','FENCE_LOST'); end if;
    if p_op='activate_release' then
      update leaderboard_private.runs set lease_id=null,lease_until=null,lease_head=null where id=r.id;
      return jsonb_build_object('released',true);
    end if;
    if p->'checkpoint'->>'codec'<>'gzip-base64' or (p->'checkpoint'->>'decodedBytes')::bigint not between 1 and 8388608 then
      return jsonb_build_object('error','VERIFIER_CAPACITY');
    end if;
    begin
      perform leaderboard_private.settle_budget(r.id,r.lease_id,octet_length((p->'checkpoint')::text));
      update leaderboard_private.runs set status='active',activated_at=t,checkpoint=p->'checkpoint',checkpoint_revision=1,
        expires_at=t+make_interval(secs=>active_seconds),renew_after=t+make_interval(secs=>active_seconds::double precision/2),
        capability_revision=capability_revision+1,lease_id=null,lease_until=null,lease_head=null,pending_hash=null
        where id=r.id returning * into r;
      return leaderboard_private.response(r);
    exception
      when sqlstate 'P0B01' then return jsonb_build_object('error','SERVICE_BUDGET_EXHAUSTED');
      when sqlstate 'P0B02' then return jsonb_build_object('error','VERIFIER_CAPACITY');
      when sqlstate 'P0B03' then return jsonb_build_object('error','FENCE_LOST');
    end;
  end if;
  if p_op not in ('claim','commit','reject','release','renew','finish','publish') then return jsonb_build_object('error','BAD_REQUEST'); end if;
  begin
    if p_op='claim' then
      if coalesce(r.checkpoint->>'decodedBytes','') !~ '^[0-9]{1,8}$'
        then raise exception 'Invalid checkpoint envelope' using errcode='P0B02'; end if;
      decoded:=(r.checkpoint->>'decodedBytes')::integer;
      if decoded not between 1 and 8388608 then raise exception 'Invalid checkpoint envelope' using errcode='P0B02'; end if;
      reserved_lease:=gen_random_uuid();
      if not leaderboard_private.charge_budget(36262144+2*octet_length(r.checkpoint::text),
        600*(1+(decoded+262143)/262144),r.id,reserved_lease)
        then raise exception 'Budget exhausted' using errcode='P0B01'; end if;
    end if;
    result:=public.fh_private_rpc(p_op,p);
    if result ? 'error' then raise exception 'No work granted' using errcode='P0B04'; end if;
    if p_op='claim' then
      if not result ? 'fence' then raise exception 'No work granted' using errcode='P0B04'; end if;
      update leaderboard_private.budget_charges set lease_id=(result->'fence'->>'leaseId')::uuid
        where lease_id=reserved_lease;
    elsif p_op='commit' then
      perform leaderboard_private.settle_budget(r.id,(p->'fence'->>'leaseId')::uuid,octet_length((p->'checkpoint')::text));
    end if;
    return result;
  exception
    when sqlstate 'P0B01' then return jsonb_build_object('error','SERVICE_BUDGET_EXHAUSTED');
    when sqlstate 'P0B02' then return jsonb_build_object('error','VERIFIER_CAPACITY');
    when sqlstate 'P0B03' then return jsonb_build_object('error','FENCE_LOST');
    when sqlstate 'P0B04' then return result;
  end;
end;
$$;
