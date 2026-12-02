begin;
set local statement_timeout='15s';
set local lock_timeout='3s';
do $$
declare
  source_run leaderboard_private.runs; r leaderboard_private.runs;
  ids uuid[]; victim uuid; incoming uuid; i integer; cleanup_path text;
  result jsonb; evidence jsonb; checkpoint jsonb; departure timestamptz; deadline timestamptz;
begin
  perform 1 from leaderboard_private.service_controls where id for update;
  perform 1 from leaderboard_private.boards order by id for update;
  select * into source_run from leaderboard_private.runs
    where board_id='private-feasibility-v1' and status='publication_decided' and score=87
    order by completion_order limit 1;
  if not found then raise exception 'A verified terminal fixture is required'; end if;
  update leaderboard_private.boards set publication=true where id=source_run.board_id;
  delete from leaderboard_private.entries where board_id=source_run.board_id;

  foreach cleanup_path in array array['scheduled','legacy'] loop
    ids:='{}';
    -- Rollback-only ranking fixtures reuse a verified score/state. Earlier completion
    -- makes the incoming run better-ranked without fabricating a higher replay score.
    for i in 1..11 loop
      r:=source_run; r.id:=gen_random_uuid(); r.token_digest:=repeat('b',64);
      r.completion_order:=case when i=11 then 19 else i*2 end;
      r.expires_at:=clock_timestamp()-interval '1 hour';
      r.review_after:=clock_timestamp()-interval '1 minute';
      r.review_seconds:=120; r.finish_receipt:=null; r.publication_receipt:=null;
      if i=11 then r.status:='replay_complete'; r.expires_at:=clock_timestamp()+interval '60 seconds'; end if;
      insert into leaderboard_private.runs select r.*;
      insert into leaderboard_private.chunks(run_id,sequence,fingerprint,previous_hash,start_tick,end_tick,body,receipt)
        select r.id,sequence,fingerprint,previous_hash,start_tick,end_tick,body,receipt
        from leaderboard_private.chunks where run_id=source_run.id;
      ids:=array_append(ids,r.id);
      if i<=10 then
        insert into leaderboard_private.entries(run_id,board_id,nickname,score,completion_order)
          values(r.id,r.board_id,'Retained',r.score,r.completion_order);
      end if;
    end loop;
    victim:=ids[10]; incoming:=ids[11];
    select r1.checkpoint into checkpoint from leaderboard_private.runs r1 where id=victim;
    select jsonb_agg(to_jsonb(c) order by sequence) into evidence from leaderboard_private.chunks c where run_id=victim;
    if checkpoint is null or evidence is null then raise exception 'Regression fixture has no accepted evidence'; end if;
    result:=public.fh_private_rpc('finish',jsonb_build_object('id',incoming,'digest',repeat('b',64),
      'nextSequence',r.next_sequence,'tick',r.tick,'lastChunkHash',r.last_hash));
    if result->'result'->>'qualifies' is distinct from 'true' then raise exception 'Incoming fixture must qualify'; end if;
    departure:=clock_timestamp();
    result:=public.fh_private_rpc('publish',jsonb_build_object('id',incoming,'digest',repeat('b',64),'nickname','Earlier'));
    if result->'publication'->>'outcome' is distinct from 'published' then raise exception 'Publication failed: %',result; end if;
    if (select visible from leaderboard_private.entries where run_id=victim) is distinct from false
      then raise exception 'Expired leader was not displaced'; end if;
    select review_after into deadline from leaderboard_private.runs where id=victim;
    if deadline is null or deadline<departure+interval '120 seconds'
      then raise exception 'Departure did not restart the review window'; end if;
    if cleanup_path='scheduled' then perform public.fh_leaderboard_cleanup();
    else perform public.fh_private_rpc('cleanup','{}'::jsonb);
    end if;
    if (select r1.checkpoint from leaderboard_private.runs r1 where id=victim) is distinct from checkpoint
      then raise exception '% immediate cleanup lost the departed checkpoint',cleanup_path; end if;
    if (select jsonb_agg(to_jsonb(c) order by sequence) from leaderboard_private.chunks c where run_id=victim) is distinct from evidence
      then raise exception '% immediate cleanup lost the accepted prefix or receipts',cleanup_path; end if;

    deadline:=clock_timestamp()+interval '1 day';
    update leaderboard_private.runs set review_after=deadline where id=ids[1];
    update leaderboard_private.entries set visible=false where run_id=ids[1];
    if cleanup_path='scheduled' then perform public.fh_leaderboard_cleanup();
    else perform public.fh_private_rpc('cleanup','{}'::jsonb);
    end if;
    if (select review_after from leaderboard_private.runs where id=ids[1]) is distinct from deadline
      then raise exception '% departure/cleanup shortened an existing later deadline',cleanup_path; end if;
    departure:=clock_timestamp();
    delete from leaderboard_private.entries where run_id=ids[2];
    if not exists(select 1 from leaderboard_private.runs where id=ids[2] and review_after>=departure+interval '120 seconds')
      then raise exception 'Operator removal bypassed departure retention'; end if;
    update leaderboard_private.runs set review_after=clock_timestamp()-interval '1 second' where id=victim;
    if cleanup_path='scheduled' then perform public.fh_leaderboard_cleanup();
    else perform public.fh_private_rpc('cleanup','{}'::jsonb);
    end if;
    if exists(select 1 from leaderboard_private.runs where id=victim) or
      exists(select 1 from leaderboard_private.chunks where run_id=victim)
      then raise exception '% expired departure evidence was not cleaned',cleanup_path; end if;
    if (select review_after from leaderboard_private.runs where id=ids[1]) is distinct from deadline
      then raise exception '% eventual cleanup lost a later-deadline run',cleanup_path; end if;
    delete from leaderboard_private.entries where run_id=any(ids);
    delete from leaderboard_private.runs where id=any(ids);
  end loop;
end;
$$;
rollback;
select 'passed: scheduled and legacy cleanup retain displaced checkpoint/full inputs/receipts and later deadlines; eventual eligible cleanup and removal retention' as result,
  clock_timestamp() as completed_at;
