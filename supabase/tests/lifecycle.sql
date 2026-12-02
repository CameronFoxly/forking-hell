begin;
do $$
declare
  prepared jsonb; claimed jsonb; newer jsonb; result jsonb; request jsonb; saved leaderboard_private.runs;
  run_id uuid:=gen_random_uuid(); rule text; before_count integer;
begin
  select ruleset into rule from leaderboard_private.boards where id='acceptance-v1';
  select count(*) into before_count from leaderboard_private.runs where board_id='private-feasibility-v1';
  request:=jsonb_build_object('board','acceptance-v1','id',run_id,'ruleset',rule,'seed',11,
    'digest',repeat('a',64),'keyDigest',repeat('b',64));
  if public.fh_leaderboard_rpc('prepare',request)->>'error' is distinct from 'SERVICE_UNAVAILABLE'
    then raise exception 'Disabled admission created a run'; end if;
  update leaderboard_private.boards set public_admission=true,verification=true,publication=true where id='acceptance-v1';
  prepared:=public.fh_leaderboard_rpc('prepare',request);
  if prepared->'head'->>'status' is distinct from 'prepared' then raise exception 'Preparation failed: %',prepared; end if;
  select * into saved from leaderboard_private.runs where id=run_id;
  if saved.checkpoint is not null or saved.activated_at is not null then raise exception 'Preparation initialized authority early'; end if;
  if public.fh_leaderboard_rpc('prepare',request)->>'error' is distinct from 'PREPARE_ALREADY_ISSUED'
    then raise exception 'Prepare key created a second capability'; end if;
  if public.fh_leaderboard_rpc('activate_claim',request||jsonb_build_object('board','global-v1'))->>'error' is distinct from 'INVALID_CAPABILITY'
    then raise exception 'Acceptance capability crossed board boundaries'; end if;
  if public.fh_leaderboard_rpc('renew',request||'{"expectedRevision":0}'::jsonb)->>'error' is distinct from 'RUN_STATE'
    then raise exception 'A prepared run renewed indefinitely'; end if;
  claimed:=public.fh_leaderboard_rpc('activate_claim',request);
  if claimed->'fence' is null or claimed->>'seed'<>'11' then raise exception 'Activation was not claimed'; end if;
  if public.fh_leaderboard_rpc('activate_claim',request)->>'error' is distinct from 'VERIFICATION_BUSY'
    then raise exception 'Concurrent activation was not excluded'; end if;
  result:=public.fh_leaderboard_rpc('activate_release',request||jsonb_build_object('fence',claimed->'fence'));
  if result->>'released' is distinct from 'true' then raise exception 'Activation release failed'; end if;
  newer:=public.fh_leaderboard_rpc('activate_claim',request);
  if newer->'fence'->>'epoch'=claimed->'fence'->>'epoch' then raise exception 'Reclaim reused an epoch'; end if;
  foreach result in array array[
    public.fh_leaderboard_rpc('activate_release',request||jsonb_build_object('fence',claimed->'fence')),
    public.fh_leaderboard_rpc('activate_commit',request||jsonb_build_object('fence',claimed->'fence'))
  ] loop
    if result->>'error' is distinct from 'FENCE_LOST' then raise exception 'Stale activation changed authority'; end if;
  end loop;
  if (select lease_epoch from leaderboard_private.runs where id=run_id)<>(newer->'fence'->>'epoch')::bigint
    then raise exception 'Stale failure released newer activation'; end if;
  update leaderboard_private.runs set expires_at=clock_timestamp()-interval '1 second',lease_until=clock_timestamp()-interval '1 second' where id=run_id;
  perform public.fh_leaderboard_cleanup();
  if (select status from leaderboard_private.runs where id=run_id)<>'expired' then raise exception 'Expired preparation remained live'; end if;
  update leaderboard_private.runs set review_after=clock_timestamp()-interval '1 second' where id=run_id;
  perform public.fh_leaderboard_cleanup();
  if exists(select 1 from leaderboard_private.runs where id=run_id) then raise exception 'Expired preparation was not cleaned'; end if;
  if (select count(*) from leaderboard_private.runs where board_id='private-feasibility-v1')<>before_count then raise exception 'Fixture leaders were lost'; end if;
  if jsonb_array_length(public.fh_leaderboard_rpc('board','{"board":"global-v1"}'::jsonb)->'rows')<>0
    then raise exception 'Diagnostics appeared on the launch board'; end if;
  update leaderboard_private.boards set public_admission=true,verification=true,publication=true where id='global-v1';
  if public.fh_leaderboard_rpc('prepare',request||jsonb_build_object('board','global-v1','id',gen_random_uuid()))->'head'->>'status' is distinct from 'prepared'
    then raise exception 'Automatic budget admission still requires manual attestation'; end if;
end;
$$;
rollback;
select 'passed: disabled admission, one-time preparation, scoped capabilities, activation fences, expiry, cleanup and isolated leaders' as result;
