begin;
do $$
declare
  source_run leaderboard_private.runs; r leaderboard_private.runs; ids uuid[]:='{}';
  base_order bigint; i integer; request jsonb; result jsonb; qualified jsonb; decided jsonb; board_revision bigint;
begin
  select * into source_run from leaderboard_private.runs where status='publication_decided' and score=87 order by completion_order limit 1;
  if not found then raise exception 'Complete and publish a real terminal replay fixture first'; end if;
  select completion_order into base_order from leaderboard_private.boards where id=source_run.board_id for update;
  -- Rollback-only ranking fixtures reuse a verified terminal state, never invented scores or simulation state.
  for i in 1..9 loop
    r:=source_run; r.id:=gen_random_uuid(); r.token_digest:=repeat('b',64); r.status:='replay_complete';
    r.finish_receipt:=null; r.publication_receipt:=null; r.review_after:=null;
    r.completion_order:=base_order+i; r.expires_at:=clock_timestamp()+interval '60 seconds';
    insert into leaderboard_private.runs select r.*;
    ids:=array_append(ids,r.id);
    request:=jsonb_build_object('id',r.id,'digest',r.token_digest,'nextSequence',r.next_sequence,'tick',r.tick,'lastChunkHash',r.last_hash);
    result:=public.fh_private_rpc('finish',request);
    if result->'result'->>'qualifies' is distinct from 'true' then raise exception 'Initial finish snapshot did not qualify'; end if;
    if i=9 then qualified:=result->'result'; end if;
  end loop;
  for i in reverse 8..1 loop
    result:=public.fh_private_rpc('publish',jsonb_build_object('id',ids[i],'digest',repeat('b',64),'nickname','Ordered '||i));
    if result->'publication'->>'outcome' is distinct from 'published' then raise exception 'Reverse-order publication failed'; end if;
  end loop;
  if (select count(*) from leaderboard_private.entries where board_id=source_run.board_id and visible)<>10 then raise exception 'Board does not have exactly ten entries'; end if;
  if (select array_agg(e.run_id order by e.completion_order,e.run_id) from leaderboard_private.entries e where e.run_id=any(ids) and e.visible)<>ids[1:8]
    then raise exception 'Publication arrival changed completion ordering'; end if;
  result:=public.fh_private_rpc('publish',jsonb_build_object('id',ids[9],'digest',repeat('b',64),'nickname','Late'));
  decided:=result->'publication';
  if decided->>'outcome' is distinct from 'no_longer_qualifies' then raise exception 'Stale qualification bypassed the final cutoff'; end if;
  select b.revision into board_revision from leaderboard_private.boards b where b.id=source_run.board_id;
  if public.fh_private_rpc('publish',jsonb_build_object('id',ids[9],'digest',repeat('b',64),'nickname','Late'))->'publication' is distinct from decided
    then raise exception 'Publication receipt is not immutable'; end if;
  if public.fh_private_rpc('publish',jsonb_build_object('id',ids[9],'digest',repeat('b',64),'nickname','Rename'))->>'error' is distinct from 'PUBLICATION_DECIDED'
    then raise exception 'Nickname mutation was accepted'; end if;
  if (select b.revision from leaderboard_private.boards b where b.id=source_run.board_id)<>board_revision then raise exception 'Retries changed board revision'; end if;
  request:=jsonb_build_object('id',ids[9],'digest',repeat('b',64),'nextSequence',source_run.next_sequence,'tick',source_run.tick,'lastChunkHash',source_run.last_hash);
  if public.fh_private_rpc('finish',request)->'result' is distinct from qualified then raise exception 'Finish snapshot changed with the board'; end if;
  update leaderboard_private.runs set expires_at=clock_timestamp()-interval '1 second',review_after=clock_timestamp()-interval '1 second' where id=any(ids);
  perform public.fh_private_rpc('cleanup','{}'::jsonb);
  if exists(select 1 from leaderboard_private.runs where id=ids[9]) then raise exception 'Expired losing fixture not removed'; end if;
  if (select count(*) from leaderboard_private.runs where id=any(ids[1:8]))<>8 then raise exception 'Cleanup deleted a leader'; end if;
end;
$$;
rollback;
select 'passed: top-ten cutoff recheck, completion-order ties, immutable finish/publication receipts and leader preservation' as result;
