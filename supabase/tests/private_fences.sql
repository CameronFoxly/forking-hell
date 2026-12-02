begin;
do $$
declare
  r leaderboard_private.runs; before_row jsonb; request jsonb; first_claim jsonb; second_claim jsonb;
  third_claim jsonb; result jsonb; operation text; body text;
begin
  select * into r from leaderboard_private.runs where status='active' order by id limit 1;
  if not found then raise exception 'Initialize a real private replay fixture first'; end if;
  r.id:=gen_random_uuid(); r.token_digest:=repeat('a',64); r.lease_id:=null; r.lease_epoch:=0;
  r.lease_until:=null; r.lease_head:=null; r.pending_hash:=null; r.expires_at:=clock_timestamp()+interval '90 seconds';
  r.renew_after:=clock_timestamp()-interval '1 second'; r.capability_revision:=0;
  insert into leaderboard_private.runs select r.*;
  body:=jsonb_build_object('protocol',1,'ruleset',r.ruleset,'sequence',r.next_sequence,'startTick',r.tick,
    'commands',jsonb_build_array(jsonb_build_object('op','effects','tick',r.tick,'reduced',false)))::text;
  request:=jsonb_build_object('id',r.id,'digest',r.token_digest,'sequence',r.next_sequence,
    'startTick',r.tick,'endTick',r.tick,'previousHash',r.last_hash,'body',body,
    'fingerprint',encode(sha256(convert_to('FH/chunk/v1'||chr(10)||r.id||chr(10)||
      coalesce(r.last_hash,'none')||chr(10)||body,'UTF8')),'hex'));
  first_claim:=public.fh_private_rpc('claim',request);
  if first_claim->'fence' is null then raise exception 'Initial claim failed'; end if;
  if public.fh_private_rpc('claim',request)->>'error' is distinct from 'VERIFICATION_BUSY' then raise exception 'Live lease not exclusive'; end if;
  if public.fh_private_rpc('claim',request||jsonb_build_object('fingerprint',repeat('b',64)))->>'error' is distinct from 'SEQUENCE_CONFLICT'
    then raise exception 'Pending fingerprint not immutable'; end if;
  result:=public.fh_private_rpc('release',request||jsonb_build_object('fence',first_claim->'fence'));
  if result->>'released' is distinct from 'true' then raise exception 'Current lease did not release'; end if;
  second_claim:=public.fh_private_rpc('claim',request);
  if not coalesce((second_claim->'fence'->>'epoch')::bigint>(first_claim->'fence'->>'epoch')::bigint,false) then raise exception 'Epoch did not advance'; end if;
  select to_jsonb(x) into before_row from leaderboard_private.runs x where id=r.id;
  foreach operation in array array['commit','reject','release'] loop
    result:=public.fh_private_rpc(operation,request||jsonb_build_object('fence',first_claim->'fence'));
    if result->>'error' is distinct from 'FENCE_LOST' then raise exception 'Stale % was not fenced',operation; end if;
    if (select to_jsonb(x) from leaderboard_private.runs x where id=r.id)<>before_row then raise exception 'Stale % mutated current owner',operation; end if;
  end loop;
  update leaderboard_private.runs set lease_until=clock_timestamp()-interval '1 second' where id=r.id;
  third_claim:=public.fh_private_rpc('claim',request);
  if not coalesce((third_claim->'fence'->>'epoch')::bigint>(second_claim->'fence'->>'epoch')::bigint,false) then raise exception 'Expired takeover did not advance epoch'; end if;
  foreach operation in array array['commit','reject','release'] loop
    result:=public.fh_private_rpc(operation,request||jsonb_build_object('fence',second_claim->'fence'));
    if result->>'error' is distinct from 'FENCE_LOST' then raise exception 'Expired owner % was not fenced',operation; end if;
  end loop;
  result:=public.fh_private_rpc('reject',request||jsonb_build_object('fence',third_claim->'fence'));
  if result->>'rejected' is distinct from 'true' then raise exception 'Current semantic failure did not reject'; end if;
  if public.fh_private_rpc('claim',request)->>'error' is distinct from 'RUN_STATE' then raise exception 'Invalid run was reopened'; end if;
  update leaderboard_private.runs set status='active',renew_after=clock_timestamp()-interval '1 second',review_after=null where id=r.id;
  result:=public.fh_private_rpc('renew',request||jsonb_build_object('expectedRevision',0));
  if result->'capability' is distinct from public.fh_private_rpc('renew',request||jsonb_build_object('expectedRevision',0))->'capability'
    then raise exception 'Renew retry changed its receipt'; end if;
  update leaderboard_private.runs set expires_at=clock_timestamp(),lease_id=gen_random_uuid(),lease_until=clock_timestamp()-interval '1 second' where id=r.id;
  if public.fh_private_rpc('renew',request||jsonb_build_object('expectedRevision',1))->>'error' is distinct from 'RUN_EXPIRED' then raise exception 'Expired capability resurrected'; end if;
  perform public.fh_private_rpc('cleanup','{}'::jsonb);
  if not exists(select 1 from leaderboard_private.runs where id=r.id and status='expired' and lease_id is null) then raise exception 'Expiry cleanup failed'; end if;
  update leaderboard_private.runs set review_after=clock_timestamp()-interval '1 second' where id=r.id;
  perform public.fh_private_rpc('cleanup','{}'::jsonb);
  if exists(select 1 from leaderboard_private.runs where id=r.id) then raise exception 'Expired reviewed run not purged'; end if;
end;
$$;
rollback;
select 'passed: current release/reject, immutable pending fingerprint, six stale-write fences, takeover, renewal retry, expiry and cleanup' as result;
