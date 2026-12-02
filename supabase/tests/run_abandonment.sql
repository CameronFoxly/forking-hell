-- Local/rollback transaction fixtures only; no fabricated public scores.
begin;
set local statement_timeout='20s';
set local lock_timeout='3s';
do $$
declare
  request jsonb; claimed jsonb; result jsonb; accepted jsonb; checkpoint jsonb; saved jsonb;
  ids uuid[]:='{}'; rule text; before_bytes bigint; before_work bigint;
begin
  perform 1 from leaderboard_private.service_controls where id for update;
  if (select max_active<>10 or max_prepared<>4 or max_leases<>2 or requests_per_minute<>120 or
    requests_per_month<>100000 or database_budget_bytes<>268435456 or headroom_bytes<>100663296 or
    reservation_bytes<>8388608 or egress_limit_bytes<>2500000000 or work_limit_units<>10000000
    from leaderboard_private.service_controls where id) then raise exception 'Approved envelope changed'; end if;
  update leaderboard_private.boards set public_admission=true,verification=true,publication=true where id='acceptance-v1';
  select ruleset into rule from leaderboard_private.boards where id='acceptance-v1';
  select r.checkpoint into checkpoint from leaderboard_private.runs r where board_id='private-feasibility-v1' limit 1;
  if checkpoint is null then raise exception 'Local checkpoint fixture required'; end if;

  for i in 1..10 loop
    request:=jsonb_build_object('board','acceptance-v1','id',gen_random_uuid(),'ruleset',rule,'seed',11,
      'digest',repeat('a',64),'keyDigest',md5(i::text)||md5(i::text));
    result:=public.fh_leaderboard_rpc('prepare',request);
    if result->'head'->>'status' is distinct from 'prepared' then raise exception 'Repeated preparation %: %',i,result; end if;
    claimed:=public.fh_leaderboard_rpc('activate_claim',request);
    if claimed->'fence' is null then raise exception 'Repeated activation %: %',i,claimed; end if;
    if i%3<>0 then
      result:=public.fh_leaderboard_rpc('activate_commit',request||jsonb_build_object('fence',claimed->'fence','checkpoint',checkpoint));
      if result->'head'->>'status' is distinct from 'active' then raise exception 'Activation commit %: %',i,result; end if;
      request:=request||jsonb_build_object('sequence',0,'startTick',0,'endTick',0,'previousHash',null,
        'fingerprint',repeat('b',64),'body','{"local":"transaction-fixture"}');
      claimed:=public.fh_leaderboard_rpc('claim',request);
      if claimed->'fence' is null then raise exception 'Replay claim %: %',i,claimed; end if;
      accepted:=public.fh_leaderboard_rpc('commit',request||jsonb_build_object('fence',claimed->'fence',
        'checkpoint',checkpoint,'nextSequence',1,'tick',0,'score',4,'gameOver',i%3=2));
      if accepted->'receipt' is null then raise exception 'Replay commit %: %',i,accepted; end if;
      if i%3=1 then
        request:=request||jsonb_build_object('sequence',1,'previousHash',repeat('b',64),'fingerprint',repeat('c',64));
        claimed:=public.fh_leaderboard_rpc('claim',request);
        if claimed->'fence' is null then raise exception 'In-flight replay %: %',i,claimed; end if;
      else
        result:=public.fh_leaderboard_rpc('finish',request||jsonb_build_object('nextSequence',1,'tick',0,'lastChunkHash',repeat('b',64)));
        if result->'head'->>'status' is distinct from 'verified' then raise exception 'Completion %: %',i,result; end if;
        if i=2 then
          result:=public.fh_leaderboard_rpc('publish',request||jsonb_build_object('nickname','Local Fixture'));
          if result->'publication'->>'outcome' is distinct from 'published' then raise exception 'Local publication: %',result; end if;
        end if;
      end if;
    end if;
    select to_jsonb(r) into saved from leaderboard_private.runs r where id=(request->>'id')::uuid;
    if i=1 then
      foreach result in array array[
        public.fh_leaderboard_rpc('abandon',request||jsonb_build_object('digest',repeat('d',64))),
        public.fh_leaderboard_rpc('abandon',request||jsonb_build_object('id',gen_random_uuid())),
        public.fh_leaderboard_rpc('abandon',request||jsonb_build_object('board','global-v1'))
      ] loop
        if result->>'error' is distinct from 'INVALID_CAPABILITY' then raise exception 'Unauthenticated/cross-run release succeeded'; end if;
      end loop;
      if (select to_jsonb(r) from leaderboard_private.runs r where id=(request->>'id')::uuid) is distinct from saved
        then raise exception 'Unauthorized exit changed the run'; end if;
    end if;
    select egress_used_bytes,work_used_units into before_bytes,before_work from leaderboard_private.service_controls where id;
    if public.fh_leaderboard_rpc('abandon',request)->>'released' is distinct from 'true'
      then raise exception 'Exit % was not accepted',i; end if;
    if (select egress_used_bytes<>before_bytes+32768 or work_used_units<>before_work from leaderboard_private.service_controls where id)
      then raise exception 'Exit refunded work or bypassed its request allowance'; end if;
    if i%3=2 then
      if (select to_jsonb(r) from leaderboard_private.runs r where id=(request->>'id')::uuid) is distinct from saved
        then raise exception 'Exit changed a completed run'; end if;
      if i=2 and not exists(select 1 from leaderboard_private.entries where run_id=(request->>'id')::uuid and visible)
        then raise exception 'Exit unpublished a leader'; end if;
    else
      if not exists(select 1 from leaderboard_private.runs r where id=(request->>'id')::uuid and status='revoked' and
        lease_id=(saved->>'lease_id')::uuid and lease_until=(saved->>'lease_until')::timestamptz and
        lease_head is null and pending_hash is null and capability_revision=(saved->>'capability_revision')::bigint+1 and
        lease_epoch=(saved->>'lease_epoch')::bigint+1 and review_after>=clock_timestamp()+interval '23 hours' and
        to_jsonb(r)->'checkpoint' is not distinct from saved->'checkpoint')
        then raise exception 'Exit lost evidence, retention or fencing'; end if;
      result:=public.fh_leaderboard_rpc(case when i%3=0 then 'activate_commit' else 'commit' end,
        request||jsonb_build_object('fence',claimed->'fence','checkpoint',checkpoint,'nextSequence',2,'tick',0,'score',0,'gameOver',false));
      if result->>'error' is distinct from 'RUN_REVOKED' then raise exception 'Late work resurrected an abandoned run'; end if;
      if exists(select 1 from leaderboard_private.runs where id=(request->>'id')::uuid and
        (lease_id is not null or lease_until is not null)) then raise exception 'Returned worker kept its slot'; end if;
      if exists(select 1 from leaderboard_private.budget_charges where lease_id=(claimed->'fence'->>'leaseId')::uuid and settled)
        then raise exception 'Late work settled an abandoned reservation'; end if;
      if i%3=1 and (select receipt from leaderboard_private.chunks where run_id=(request->>'id')::uuid and sequence=0)
        is distinct from accepted->'receipt' then raise exception 'Accepted receipt changed'; end if;
    end if;
    select to_jsonb(r) into saved from leaderboard_private.runs r where id=(request->>'id')::uuid;
    if public.fh_leaderboard_rpc('abandon',request)->>'released' is distinct from 'true' or
      (select to_jsonb(r) from leaderboard_private.runs r where id=(request->>'id')::uuid) is distinct from saved
      then raise exception 'Duplicate exit changed authority/retention'; end if;
    if exists(select 1 from leaderboard_private.runs where board_id='acceptance-v1' and status in ('prepared','active') and expires_at>clock_timestamp())
      then raise exception 'Repeated play % leaked an admission slot',i; end if;
  end loop;

  -- Local transaction-only counter fixture isolates occupancy from the minute limit.
  update leaderboard_private.service_controls set minute_requests=0 where id;
  for i in 1..11 loop
    ids:=array_append(ids,gen_random_uuid());
    request:=jsonb_build_object('board','acceptance-v1','id',ids[i],'ruleset',rule,'seed',11,
      'digest',repeat('a',64),'keyDigest',md5((100+i)::text)||md5((100+i)::text));
    result:=public.fh_leaderboard_rpc('prepare',request);
    if result->'head'->>'status' is distinct from 'prepared' then raise exception 'Capacity preparation %: %',i,result; end if;
    claimed:=public.fh_leaderboard_rpc('activate_claim',request);
    if i<=10 then
      if claimed->'fence' is null then raise exception 'Active slot % rejected: %',i,claimed; end if;
      result:=public.fh_leaderboard_rpc('activate_commit',request||jsonb_build_object('fence',claimed->'fence','checkpoint',checkpoint));
      if result->'head'->>'status' is distinct from 'active' then raise exception 'Active slot % failed',i; end if;
    elsif claimed->>'error' is distinct from 'ADMISSION_BUSY' then raise exception 'Eleventh active slot admitted'; end if;
  end loop;
  perform public.fh_leaderboard_rpc('abandon',request||jsonb_build_object('id',ids[1]));
  if public.fh_leaderboard_rpc('activate_claim',request)->'fence' is null then raise exception 'Released slot not reusable'; end if;
  request:=request||jsonb_build_object('id',ids[2],'sequence',0,'startTick',0,'endTick',0,
    'previousHash',null,'fingerprint',repeat('b',64),'body','{"local":"transaction-fixture"}');
  claimed:=public.fh_leaderboard_rpc('claim',request);
  if claimed->'fence' is null then raise exception 'Second verifier lease rejected'; end if;
  if public.fh_leaderboard_rpc('claim',request||jsonb_build_object('id',ids[3]))->>'error' is distinct from 'VERIFICATION_BUSY'
    then raise exception 'Third verifier lease admitted'; end if;
  perform public.fh_leaderboard_rpc('abandon',request);
  if public.fh_leaderboard_rpc('claim',request||jsonb_build_object('id',ids[3]))->>'error' is distinct from 'VERIFICATION_BUSY'
    then raise exception 'Abandon freed a still-running worker early'; end if;
  result:=public.fh_leaderboard_rpc('release',request||jsonb_build_object('fence',
    claimed->'fence'||jsonb_build_object('leaseId',gen_random_uuid())));
  if result->>'error' is distinct from 'RUN_REVOKED' or
    public.fh_leaderboard_rpc('claim',request||jsonb_build_object('id',ids[3]))->>'error' is distinct from 'VERIFICATION_BUSY'
    then raise exception 'Wrong worker acknowledged departure'; end if;
  if public.fh_leaderboard_rpc('release',request||jsonb_build_object('fence',claimed->'fence'))->>'error'
    is distinct from 'RUN_REVOKED' then raise exception 'Departed worker revived'; end if;
  if public.fh_leaderboard_rpc('claim',request||jsonb_build_object('id',ids[3]))->'fence' is null
    then raise exception 'Returned worker did not free the verifier lease'; end if;

  update leaderboard_private.service_controls set month_requests=requests_per_month where id;
  if public.fh_leaderboard_rpc('board','{"board":"acceptance-v1"}'::jsonb)->>'error' is distinct from 'SERVICE_BUDGET_EXHAUSTED'
    then raise exception 'Monthly request exhaustion mislabeled as transient busy'; end if;
  update leaderboard_private.service_controls set month_requests=0,minute_requests=requests_per_minute where id;
  if public.fh_leaderboard_rpc('board','{"board":"acceptance-v1"}'::jsonb)->>'error' is distinct from 'RATE_LIMITED'
    then raise exception 'Minute request guard changed'; end if;
  if has_function_privilege('anon','public.fh_leaderboard_rpc(text,jsonb)','execute') or
    has_function_privilege('authenticated','public.fh_leaderboard_rpc(text,jsonb)','execute') or
    not has_function_privilege('service_role','public.fh_leaderboard_rpc(text,jsonb)','execute')
    then raise exception 'Dispatcher grants changed'; end if;
end;
$$;
rollback;
select 'passed: ten repeated plays, in-flight exits, auth, idempotency, terminal leaders, evidence, budget fences, ten slots/two workers and rate categories' as result;
