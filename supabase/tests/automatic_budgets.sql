begin;
set local statement_timeout='20s';
set local lock_timeout='3s';
do $$
declare
  request jsonb; claimed jsonb; newer jsonb; committed jsonb; result jsonb;
  source_checkpoint jsonb; checkpoint_size bigint; before_bytes bigint; before_work bigint;
  run_id uuid:=gen_random_uuid(); lease uuid; rule text; body text; fingerprint text:=repeat('c',64);
begin
  perform 1 from leaderboard_private.service_controls where id for update;
  perform 1 from leaderboard_private.boards order by id for update;
  delete from leaderboard_private.budget_charges;
  update leaderboard_private.service_controls set budget_month=date_trunc('month',clock_timestamp(),'UTC'),
    egress_used_bytes=egress_limit_bytes-1000,work_used_units=0,minute_requests=0,month_requests=0 where id;
  if not leaderboard_private.charge_budget(1000,0) or leaderboard_private.charge_budget(1,0)
    then raise exception 'Last transfer allowance was overspent'; end if;
  if (select egress_used_bytes<>egress_limit_bytes from leaderboard_private.service_controls where id)
    then raise exception 'Rejected transfer changed accounting'; end if;
  update leaderboard_private.service_controls set egress_used_bytes=250000000,work_used_units=work_limit_units-600 where id;
  if not leaderboard_private.charge_budget(0,600) or leaderboard_private.charge_budget(0,1)
    then raise exception 'Work allowance was overspent'; end if;
  begin
    perform leaderboard_private.charge_budget(9223372036854775807,0);
    raise exception 'Oversized arithmetic accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform leaderboard_private.charge_budget(-1,0);
    raise exception 'Negative charge accepted';
  exception when invalid_parameter_value then null;
  end;

  delete from leaderboard_private.budget_charges;
  update leaderboard_private.service_controls set budget_month=date_trunc('month',clock_timestamp(),'UTC')-interval '1 month',
    egress_used_bytes=egress_limit_bytes,work_used_units=work_limit_units where id;
  insert into leaderboard_private.budget_charges(period_start,charged_at,egress_bytes,work_units)
    select budget_month,clock_timestamp(),12345,77 from leaderboard_private.service_controls where id;
  insert into leaderboard_private.budget_charges(period_start,charged_at,egress_bytes,work_units)
    select budget_month,clock_timestamp()-interval '2 hours',999999,999 from leaderboard_private.service_controls where id;
  perform leaderboard_private.charge_budget(0,0);
  if (select egress_used_bytes<>250012345 or work_used_units<>77 from leaderboard_private.service_controls where id)
    then raise exception 'Monthly rollover lost recent transfer/work or reserve'; end if;
  if exists(select 1 from leaderboard_private.budget_charges where charged_at<clock_timestamp()-interval '1 hour')
    then raise exception 'Expired accounting history was not pruned'; end if;
  perform leaderboard_private.charge_budget(0,0);
  if (select egress_used_bytes<>250012345 or work_used_units<>77 from leaderboard_private.service_controls where id)
    then raise exception 'Repeated rollover duplicated carry'; end if;
  update leaderboard_private.service_controls set budget_month=budget_month+interval '1 month' where id;
  if leaderboard_private.charge_budget(1,0) then raise exception 'Clock reversal reopened a budget'; end if;
  update leaderboard_private.service_controls set budget_month=date_trunc('month',clock_timestamp(),'UTC'),
    egress_used_bytes=250000000,work_used_units=0 where id;
  delete from leaderboard_private.budget_charges;

  select ruleset into rule from leaderboard_private.boards where id='global-v1';
  select checkpoint into source_checkpoint from leaderboard_private.runs
    where board_id='private-feasibility-v1' and status='publication_decided' order by id limit 1;
  if source_checkpoint is null then raise exception 'Verified fixture required'; end if;
  checkpoint_size:=octet_length(source_checkpoint::text);
  request:=jsonb_build_object('board','global-v1','id',run_id,'ruleset',rule,'seed',11,
    'digest',repeat('a',64),'keyDigest',repeat('d',64));
  if public.fh_leaderboard_rpc('prepare',request)->>'error' is distinct from 'SERVICE_UNAVAILABLE'
    then raise exception 'Kill switch bypassed'; end if;
  update leaderboard_private.boards set public_admission=true,verification=true,publication=true where id='global-v1';
  if public.fh_leaderboard_rpc('prepare',request)->'head'->>'status' is distinct from 'prepared'
    then raise exception 'Preparation still needs manual attestation'; end if;
  update leaderboard_private.service_controls set work_used_units=work_limit_units where id;
  if public.fh_leaderboard_rpc('activate_claim',request)->>'error' is distinct from 'SERVICE_BUDGET_EXHAUSTED'
    then raise exception 'Exhaustion did not prevent work'; end if;
  if exists(select 1 from leaderboard_private.runs where id=run_id and lease_id is not null)
    then raise exception 'Denied work retained an unpaid lease'; end if;
  update leaderboard_private.service_controls set work_used_units=0 where id;
  claimed:=public.fh_leaderboard_rpc('activate_claim',request);
  lease:=(claimed->'fence'->>'leaseId')::uuid;
  if lease is null or not exists(select 1 from leaderboard_private.budget_charges where lease_id=lease and output_reserved_bytes=36000000)
    then raise exception 'Activation was not prepaid'; end if;
  select egress_used_bytes into before_bytes from leaderboard_private.service_controls where id;
  result:=public.fh_leaderboard_rpc('activate_commit',request||jsonb_build_object('fence',claimed->'fence','checkpoint',source_checkpoint));
  if result->'head'->>'status' is distinct from 'active' then raise exception 'Activation failed: %',result; end if;
  if (select egress_used_bytes from leaderboard_private.service_controls where id)<>before_bytes-36000000+2*checkpoint_size
    then raise exception 'Successful settlement was not exact'; end if;
  select egress_used_bytes into before_bytes from leaderboard_private.service_controls where id;
  if public.fh_leaderboard_rpc('activate_commit',request||jsonb_build_object('fence',claimed->'fence','checkpoint',source_checkpoint))->>'error' is distinct from 'FENCE_LOST'
    then raise exception 'Repeated settlement succeeded'; end if;
  if (select egress_used_bytes from leaderboard_private.service_controls where id)<>before_bytes
    then raise exception 'Repeated settlement refunded twice'; end if;
  select work_used_units into before_work from leaderboard_private.service_controls where id;
  if public.fh_leaderboard_rpc('activate_claim',request)->'head'->>'status' is distinct from 'active' or
    (select work_used_units from leaderboard_private.service_controls where id)<>before_work
    then raise exception 'Activation receipt retry repeated work'; end if;

  -- These are transaction fixtures using an already verified payload, not a new replay proof.
  body:=jsonb_build_object('protocol',1,'ruleset',rule,'sequence',0,'startTick',0,
    'commands',jsonb_build_array(jsonb_build_object('op','effects','tick',0,'reduced',false)))::text;
  request:=request||jsonb_build_object('sequence',0,'startTick',0,'endTick',0,'previousHash',null,'fingerprint',fingerprint,'body',body);
  claimed:=public.fh_leaderboard_rpc('claim',request);
  if claimed->'checkpoint' is distinct from source_checkpoint then raise exception 'Paid claim lost checkpoint'; end if;
  if not exists(select 1 from leaderboard_private.budget_charges where lease_id=(claimed->'fence'->>'leaseId')::uuid
    and egress_bytes=36262144+2*checkpoint_size
    and work_units=600*(1+((source_checkpoint->>'decodedBytes')::integer+262143)/262144))
    then raise exception 'Variable-state read/work was not prepaid'; end if;
  select work_used_units into before_work from leaderboard_private.service_controls where id;
  if public.fh_leaderboard_rpc('claim',request)->>'error' is distinct from 'VERIFICATION_BUSY'
    then raise exception 'Overlapping claim granted duplicate work'; end if;
  if (select work_used_units from leaderboard_private.service_controls where id)<>before_work
    then raise exception 'Rejected overlap leaked a work reservation'; end if;
  select egress_used_bytes into before_bytes from leaderboard_private.service_controls where id;
  perform public.fh_leaderboard_rpc('release',request||jsonb_build_object('fence',claimed->'fence'));
  if (select egress_used_bytes from leaderboard_private.service_controls where id)<>before_bytes
    then raise exception 'Failed work refunded its reservation'; end if;
  newer:=public.fh_leaderboard_rpc('claim',request);
  select egress_used_bytes into before_bytes from leaderboard_private.service_controls where id;
  result:=public.fh_leaderboard_rpc('commit',request||jsonb_build_object('fence',newer->'fence','checkpoint',null,
    'nextSequence',1,'tick',0,'score',0,'gameOver',false));
  if result->>'error' is null or (select egress_used_bytes from leaderboard_private.service_controls where id)<>before_bytes
    then raise exception 'Invalid output settled or refunded work'; end if;
  result:=public.fh_leaderboard_rpc('commit',request||jsonb_build_object('fence',claimed->'fence','checkpoint',source_checkpoint,
    'nextSequence',1,'tick',0,'score',0,'gameOver',false));
  if result->>'error' is distinct from 'FENCE_LOST' or
    (select egress_used_bytes from leaderboard_private.service_controls where id)<>before_bytes
    then raise exception 'Stale worker changed prepaid state'; end if;
  committed:=public.fh_leaderboard_rpc('commit',request||jsonb_build_object('fence',newer->'fence','checkpoint',source_checkpoint,
    'nextSequence',1,'tick',0,'score',0,'gameOver',false));
  if committed->'receipt' is null then raise exception 'Prepaid commit failed: %',committed; end if;
  select egress_used_bytes,work_used_units into before_bytes,before_work from leaderboard_private.service_controls where id;
  result:=public.fh_leaderboard_rpc('claim',request);
  if result->'receipt' is distinct from committed->'receipt' or result ? 'checkpoint' then raise exception 'Retry repeated replay transfer'; end if;
  if (select work_used_units from leaderboard_private.service_controls where id)<>before_work or
    (select egress_used_bytes from leaderboard_private.service_controls where id)<>before_bytes+32768+2*octet_length(body)
    then raise exception 'Receipt retry accounting incorrect'; end if;

  request:=request||jsonb_build_object('sequence',1,'previousHash',fingerprint,'fingerprint',repeat('e',64));
  claimed:=public.fh_leaderboard_rpc('claim',request);
  if claimed->'fence' is null then raise exception 'Rollover work was not granted'; end if;
  update leaderboard_private.budget_charges set period_start=period_start-interval '1 month';
  update leaderboard_private.service_controls set budget_month=budget_month-interval '1 month',egress_used_bytes=egress_limit_bytes where id;
  perform leaderboard_private.charge_budget(0,0);
  select egress_used_bytes into before_bytes from leaderboard_private.service_controls where id;
  update leaderboard_private.service_controls set egress_limit_bytes=egress_used_bytes where id;
  result:=public.fh_leaderboard_rpc('commit',request||jsonb_build_object('fence',claimed->'fence','checkpoint',source_checkpoint,
    'nextSequence',2,'tick',0,'score',0,'gameOver',false));
  if result->'receipt' is null then raise exception 'Rollover denied prepaid commit: %',result; end if;
  if (select egress_used_bytes from leaderboard_private.service_controls where id)<>before_bytes
    then raise exception 'Cross-period settlement reopened allowance'; end if;
  if public.fh_leaderboard_rpc('board','{"board":"global-v1"}'::jsonb)->>'error' is distinct from 'SERVICE_BUDGET_EXHAUSTED'
    then raise exception 'Exhausted month allowed fresh response work'; end if;
  update leaderboard_private.service_controls set egress_limit_bytes=2500000000 where id;
  request:=request||jsonb_build_object('sequence',2,'previousHash',repeat('e',64),'fingerprint',repeat('f',64));
  claimed:=public.fh_leaderboard_rpc('claim',request);
  if claimed->'fence' is null then raise exception 'Failure-path claim was not granted'; end if;
  select egress_used_bytes into before_bytes from leaderboard_private.service_controls where id;
  perform public.fh_leaderboard_rpc('reject',request||jsonb_build_object('fence',newer->'fence'));
  if (select status from leaderboard_private.runs where id=run_id)<>'active' then raise exception 'Stale rejection invalidated new work'; end if;
  result:=public.fh_leaderboard_rpc('reject',request||jsonb_build_object('fence',claimed->'fence'));
  if result->>'error' is not null or (select status from leaderboard_private.runs where id=run_id)<>'invalid' or
    (select egress_used_bytes from leaderboard_private.service_controls where id)<>before_bytes
    then raise exception 'Rejected replay refunded or escaped its charge'; end if;
end;
$$;
rollback;
select 'passed: exhaustion, arithmetic, rollover carry, automatic admission, prepaid settlement, overlap, stale/failure fencing, receipt retries and cross-period continuity' as result,
  clock_timestamp() as completed_at;
