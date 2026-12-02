alter table leaderboard_private.boards drop constraint boards_public_admission_check;
alter table leaderboard_private.boards alter verification set default false;
alter table leaderboard_private.boards alter publication set default false;
alter table leaderboard_private.boards add column audience text not null default 'diagnostic'
  check (audience in ('diagnostic','acceptance','public'));
alter table leaderboard_private.boards add column updated_at timestamptz not null default clock_timestamp();
alter table leaderboard_private.runs alter checkpoint drop not null;
alter table leaderboard_private.runs alter activated_at drop not null;
alter table leaderboard_private.runs drop constraint runs_status_check;
alter table leaderboard_private.runs add constraint runs_status_check
  check (status in ('prepared','active','replay_complete','verified','publication_decided','invalid','expired','revoked'));

create table leaderboard_private.service_controls (
  id boolean primary key default true check (id),
  max_prepared integer not null default 4 check (max_prepared between 1 and 100),
  max_active integer not null default 2 check (max_active between 1 and 100),
  max_leases integer not null default 2 check (max_leases between 1 and 3),
  requests_per_minute integer not null default 120 check (requests_per_minute between 1 and 10000),
  requests_per_month integer not null default 100000 check (requests_per_month between 1 and 400000),
  database_budget_bytes bigint not null default 268435456 check (database_budget_bytes between 33554432 and 400000000),
  headroom_bytes bigint not null default 100663296 check (headroom_bytes>=16777216),
  reservation_bytes bigint not null default 8388608 check (reservation_bytes>=8388608),
  prepared_seconds integer not null default 60 check (prepared_seconds between 10 and 300),
  active_seconds integer not null default 900 check (active_seconds between 60 and 3600),
  publication_seconds integer not null default 600 check (publication_seconds between 60 and 3600),
  review_seconds integer not null default 86400 check (review_seconds between 60 and 86400),
  quota_verified_until timestamptz,
  minute_start timestamptz not null default date_trunc('minute',clock_timestamp()),
  minute_requests integer not null default 0,
  month_start timestamptz not null default date_trunc('month',clock_timestamp(),'UTC'),
  month_requests integer not null default 0,
  check (headroom_bytes<database_budget_bytes)
);
insert into leaderboard_private.service_controls default values;
create table leaderboard_private.prepare_keys (
  board_id text not null references leaderboard_private.boards,
  digest text not null check (digest ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz not null,
  primary key(board_id,digest)
);
create index fh_prepare_expiry on leaderboard_private.prepare_keys(expires_at);
create table leaderboard_private.moderation (
  id bigint generated always as identity primary key,
  run_id uuid not null,
  board_id text not null references leaderboard_private.boards,
  reason text not null check (char_length(reason) between 1 and 200),
  actor text not null,
  removed_at timestamptz not null default clock_timestamp()
);
alter table leaderboard_private.service_controls owner to fh_leaderboard_owner;
alter table leaderboard_private.prepare_keys owner to fh_leaderboard_owner;
alter table leaderboard_private.moderation owner to fh_leaderboard_owner;
alter table leaderboard_private.service_controls enable row level security;
alter table leaderboard_private.prepare_keys enable row level security;
alter table leaderboard_private.moderation enable row level security;
revoke all on all tables in schema leaderboard_private from public, anon, authenticated, service_role;
revoke all on all sequences in schema leaderboard_private from public, anon, authenticated, service_role;

-- Register a verifier separately before selecting it for either new board.
insert into leaderboard_private.boards(id,ruleset,audience)
  select 'global-v1',id,'public' from leaderboard_private.rulesets
    where id='fh-replay-1-c5ff301bccc948df359cf1115368a78491dea970e32d2d3fa5455b2e80abaf6c';
insert into leaderboard_private.boards(id,ruleset,audience)
  select 'acceptance-v1',id,'acceptance' from leaderboard_private.rulesets
    where id='fh-replay-1-c5ff301bccc948df359cf1115368a78491dea970e32d2d3fa5455b2e80abaf6c';

create function leaderboard_private.touch_board() returns trigger
language plpgsql set search_path = '' as $$
begin new.updated_at:=clock_timestamp(); return new; end;
$$;
alter function leaderboard_private.touch_board() owner to fh_leaderboard_owner;
revoke all on function leaderboard_private.touch_board() from public, anon, authenticated, service_role;
create trigger fh_board_updated before update of revision on leaderboard_private.boards
  for each row when (old.revision<>new.revision) execute function leaderboard_private.touch_board();

grant create on schema public to fh_leaderboard_owner;
create function public.fh_leaderboard_rpc(p_op text,p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  controls leaderboard_private.service_controls;
  b leaderboard_private.boards; r leaderboard_private.runs; c leaderboard_private.chunks;
  t timestamptz; result jsonb; live integer; allocated bigint;
begin
  -- Shared admission/reservation lock precedes every board/run/chunk lock.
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
    if not b.public_admission or not b.verification or not b.publication or
      (b.audience='public' and (controls.quota_verified_until is null or controls.quota_verified_until<=t)) then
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
    update leaderboard_private.runs set lease_id=gen_random_uuid(),lease_epoch=lease_epoch+1,
      lease_until=least(t+interval '10 seconds',expires_at),lease_head=leaderboard_private.head(r),pending_hash='activate'
      where id=r.id returning * into r;
    return leaderboard_private.response(r)||jsonb_build_object('seed',r.seed,
      'fence',jsonb_build_object('leaseId',r.lease_id,'epoch',r.lease_epoch,'head',r.lease_head,'fingerprint',r.pending_hash));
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
    update leaderboard_private.runs set status='active',activated_at=t,checkpoint=p->'checkpoint',checkpoint_revision=1,
      expires_at=t+make_interval(secs=>active_seconds),renew_after=t+make_interval(secs=>active_seconds::double precision/2),
      capability_revision=capability_revision+1,lease_id=null,lease_until=null,lease_head=null,pending_hash=null
      where id=r.id returning * into r;
    return leaderboard_private.response(r);
  end if;
  if p_op not in ('claim','commit','reject','release','renew','finish','publish') then return jsonb_build_object('error','BAD_REQUEST'); end if;
  -- The proven fenced replay and immutable-receipt transactions remain authoritative.
  return public.fh_private_rpc(p_op,p);
end;
$$;
alter function public.fh_leaderboard_rpc(text,jsonb) owner to fh_leaderboard_owner;
revoke all on function public.fh_leaderboard_rpc(text,jsonb) from public, anon, authenticated;
grant execute on function public.fh_leaderboard_rpc(text,jsonb) to service_role;

create function public.fh_leaderboard_cleanup() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b leaderboard_private.boards; r leaderboard_private.runs; t timestamptz;
  removed integer:=0; expired integer:=0; reaped integer:=0;
begin
  perform 1 from leaderboard_private.service_controls where id for update;
  for b in select * from leaderboard_private.boards order by id limit 8 for update loop
    for r in select * from leaderboard_private.runs x
      where board_id=b.id and (lease_until<=clock_timestamp() or
        (expires_at<=clock_timestamp() and not exists(select 1 from leaderboard_private.entries where run_id=x.id and visible)))
      order by expires_at,id limit 20 for update skip locked
    loop
      t:=clock_timestamp();
      if r.lease_until<=t then
        update leaderboard_private.runs set lease_id=null,lease_until=null,lease_head=null,lease_epoch=lease_epoch+1
          where id=r.id returning * into r;
        reaped:=reaped+1;
      end if;
      if r.expires_at>t or r.lease_until>t then continue; end if;
      if exists(select 1 from leaderboard_private.entries where run_id=r.id and visible) then continue; end if;
      if r.review_after is null then
        update leaderboard_private.runs set status=case when status='revoked' then status else 'expired' end,
          review_after=t+make_interval(secs=>review_seconds) where id=r.id;
        expired:=expired+1;
      elsif r.review_after<=t then
        delete from leaderboard_private.entries where run_id=r.id and not visible;
        delete from leaderboard_private.runs where id=r.id;
        removed:=removed+1;
      end if;
    end loop;
  end loop;
  delete from leaderboard_private.prepare_keys where (board_id,digest) in
    (select board_id,digest from leaderboard_private.prepare_keys where expires_at<=clock_timestamp() order by expires_at limit 100);
  return jsonb_build_object('removed',removed,'expired',expired,'reaped',reaped);
end;
$$;
alter function public.fh_leaderboard_cleanup() owner to fh_leaderboard_owner;
revoke all on function public.fh_leaderboard_cleanup() from public, anon, authenticated;
grant execute on function public.fh_leaderboard_cleanup() to service_role;

create function public.fh_leaderboard_remove(p_id uuid,p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare r leaderboard_private.runs; board text; departed boolean;
begin
  if p_reason is null or char_length(btrim(p_reason)) not between 1 and 200 then raise exception 'A bounded reason is required'; end if;
  perform 1 from leaderboard_private.service_controls where id for update;
  select board_id into board from leaderboard_private.runs where id=p_id;
  perform 1 from leaderboard_private.boards where id=board for update;
  select * into r from leaderboard_private.runs where id=p_id for update;
  if not found then raise exception 'Run not found'; end if;
  select visible into departed from leaderboard_private.entries where run_id=p_id;
  update leaderboard_private.entries set visible=false where run_id=p_id and visible;
  update leaderboard_private.runs set status='revoked',lease_id=null,lease_until=null,lease_head=null,
    lease_epoch=lease_epoch+1,review_after=greatest(review_after,clock_timestamp()+make_interval(secs=>review_seconds))
    where id=p_id;
  if departed then update leaderboard_private.boards set revision=revision+1 where id=board; end if;
  insert into leaderboard_private.moderation(run_id,board_id,reason,actor) values(p_id,board,btrim(p_reason),session_user);
end;
$$;
alter function public.fh_leaderboard_remove(uuid,text) owner to fh_leaderboard_owner;
revoke all on function public.fh_leaderboard_remove(uuid,text) from public, anon, authenticated, service_role;
revoke create on schema public from fh_leaderboard_owner;
