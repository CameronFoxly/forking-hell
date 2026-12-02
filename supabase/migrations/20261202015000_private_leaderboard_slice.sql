create role fh_leaderboard_owner nologin;
grant fh_leaderboard_owner to postgres;
grant create on schema public to fh_leaderboard_owner;
alter default privileges for role fh_leaderboard_owner revoke execute on functions from public;
create schema leaderboard_private authorization fh_leaderboard_owner;
revoke all on schema leaderboard_private from public, anon, authenticated, service_role;

create table leaderboard_private.rulesets (
  id text primary key,
  artifact text not null check (octet_length(artifact) <= 1048576),
  artifact_sha256 text not null check (artifact_sha256 ~ '^[0-9a-f]{64}$')
);
create table leaderboard_private.boards (
  id text primary key,
  ruleset text not null references leaderboard_private.rulesets,
  public_admission boolean not null default false check (not public_admission),
  verification boolean not null default true,
  publication boolean not null default true,
  revision bigint not null default 0,
  completion_order bigint not null default 0
);
create table leaderboard_private.runs (
  id uuid primary key,
  board_id text not null references leaderboard_private.boards,
  ruleset text not null references leaderboard_private.rulesets,
  seed bigint not null check (seed between 0 and 4294967295),
  token_digest text not null check (token_digest ~ '^[0-9a-f]{64}$'),
  status text not null default 'active' check (status in ('active','replay_complete','verified','publication_decided','invalid','expired')),
  activated_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null,
  renew_after timestamptz not null,
  capability_revision bigint not null default 0,
  active_seconds integer not null check (active_seconds between 1 and 3600),
  publication_seconds integer not null check (publication_seconds between 1 and 3600),
  review_seconds integer not null check (review_seconds between 0 and 86400),
  review_after timestamptz,
  next_sequence bigint not null default 0 check (next_sequence between 0 and 9007199254740991),
  tick bigint not null default 0 check (tick between 0 and 9007199254740991),
  last_hash text,
  checkpoint_revision bigint not null default 0,
  checkpoint jsonb not null check (octet_length(checkpoint::text) <= 18000000),
  score bigint not null default 0 check (score between 0 and 9007199254740991),
  completion_order bigint,
  completed_at timestamptz,
  lease_id uuid,
  lease_epoch bigint not null default 0,
  lease_until timestamptz,
  lease_head jsonb,
  pending_hash text,
  finish_receipt jsonb,
  publication_receipt jsonb
);
create table leaderboard_private.chunks (
  run_id uuid not null references leaderboard_private.runs on delete cascade,
  sequence bigint not null check (sequence between 0 and 9007199254740991),
  fingerprint text not null check (fingerprint ~ '^[0-9a-f]{64}$'),
  previous_hash text,
  start_tick bigint not null,
  end_tick bigint not null check (end_tick >= start_tick and end_tick-start_tick <= 600),
  body text not null check (octet_length(body) between 1 and 65536),
  receipt jsonb,
  primary key (run_id, sequence)
);
create table leaderboard_private.entries (
  run_id uuid primary key references leaderboard_private.runs,
  board_id text not null references leaderboard_private.boards,
  nickname text not null,
  score bigint not null,
  completion_order bigint not null,
  visible boolean not null default true
);
create index fh_run_expiry on leaderboard_private.runs(expires_at);
create index fh_run_lease on leaderboard_private.runs(lease_until) where lease_id is not null;
create index fh_visible_rank on leaderboard_private.entries(board_id, score desc, completion_order, run_id) where visible;

alter table leaderboard_private.rulesets owner to fh_leaderboard_owner;
alter table leaderboard_private.boards owner to fh_leaderboard_owner;
alter table leaderboard_private.runs owner to fh_leaderboard_owner;
alter table leaderboard_private.chunks owner to fh_leaderboard_owner;
alter table leaderboard_private.entries owner to fh_leaderboard_owner;
alter table leaderboard_private.rulesets enable row level security;
alter table leaderboard_private.boards enable row level security;
alter table leaderboard_private.runs enable row level security;
alter table leaderboard_private.chunks enable row level security;
alter table leaderboard_private.entries enable row level security;
revoke all on all tables in schema leaderboard_private from public, anon, authenticated, service_role;

create function leaderboard_private.head(r leaderboard_private.runs) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('status',r.status,'ruleset',r.ruleset,'nextSequence',r.next_sequence,
    'tick',r.tick,'lastChunkHash',r.last_hash,'checkpointRevision',r.checkpoint_revision);
$$;
create function leaderboard_private.response(r leaderboard_private.runs) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('head',leaderboard_private.head(r),'capability',
    jsonb_build_object('revision',r.capability_revision,'expiresAt',r.expires_at,'renewAfter',
      case when r.status='active' then r.renew_after else null end));
$$;
create function leaderboard_private.qualifies(r leaderboard_private.runs) returns boolean
language sql stable set search_path = '' as $$
  select count(*) < 10 from leaderboard_private.entries e
  where e.board_id=r.board_id and e.visible and
    (e.score > r.score or (e.score=r.score and
      (e.completion_order < r.completion_order or (e.completion_order=r.completion_order and e.run_id < r.id))));
$$;
alter function leaderboard_private.head(leaderboard_private.runs) owner to fh_leaderboard_owner;
alter function leaderboard_private.response(leaderboard_private.runs) owner to fh_leaderboard_owner;
alter function leaderboard_private.qualifies(leaderboard_private.runs) owner to fh_leaderboard_owner;
revoke all on all functions in schema leaderboard_private from public, anon, authenticated, service_role;

-- Service-only dispatcher; operations and relations are fixed, never caller-selected SQL.
create function public.fh_private_rpc(p_op text, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  r leaderboard_private.runs;
  b leaderboard_private.boards;
  c leaderboard_private.chunks;
  rid uuid;
  board text;
  t timestamptz;
  result jsonb;
  name text;
  removed integer := 0;
  expired integer := 0;
  reaped integer := 0;
begin
  if p_op='fixture' then
    if p->>'board' <> 'private-feasibility-v1' or p->>'ruleset' is null then
      return jsonb_build_object('error','BAD_REQUEST');
    end if;
    insert into leaderboard_private.rulesets(id,artifact,artifact_sha256)
      values(p->>'ruleset',p->>'artifact',p->>'artifactHash') on conflict do nothing;
    if not exists(select 1 from leaderboard_private.rulesets where id=p->>'ruleset' and artifact_sha256=p->>'artifactHash') then
      return jsonb_build_object('error','RULESET_CONFLICT');
    end if;
    insert into leaderboard_private.boards(id,ruleset) values(p->>'board',p->>'ruleset') on conflict do nothing;
    select * into b from leaderboard_private.boards where id=p->>'board' for update;
    if b.ruleset <> p->>'ruleset' then return jsonb_build_object('error','RULESET_CONFLICT'); end if;
    t := clock_timestamp();
    insert into leaderboard_private.runs(id,board_id,ruleset,seed,token_digest,expires_at,renew_after,
      active_seconds,publication_seconds,review_seconds,checkpoint)
    values((p->>'id')::uuid,b.id,b.ruleset,(p->>'seed')::bigint,p->>'digest',
      t+make_interval(secs=>(p->>'activeSeconds')::integer),
      t+make_interval(secs=>(p->>'activeSeconds')::double precision/2),
      (p->>'activeSeconds')::integer,(p->>'publicationSeconds')::integer,(p->>'reviewSeconds')::integer,p->'checkpoint')
      returning * into r;
    return leaderboard_private.response(r);
  end if;

  if p_op='cleanup' then
    select * into b from leaderboard_private.boards where id='private-feasibility-v1' for update;
    for r in select * from leaderboard_private.runs
      where board_id=b.id and (expires_at<=clock_timestamp() or lease_until<=clock_timestamp())
      order by expires_at,id limit 20 for update skip locked
    loop
      t := clock_timestamp();
      if r.lease_until<=t then
        update leaderboard_private.runs set lease_id=null,lease_until=null,lease_head=null,lease_epoch=lease_epoch+1
          where id=r.id returning * into r;
        reaped := reaped+1;
      end if;
      if r.expires_at>t or r.lease_until>t then continue; end if;
      if exists(select 1 from leaderboard_private.entries where run_id=r.id and visible) then continue; end if;
      if r.review_after is null then
        update leaderboard_private.runs set status='expired',review_after=t+make_interval(secs=>r.review_seconds)
          where id=r.id;
        expired := expired+1;
      elsif r.review_after<=t then
        delete from leaderboard_private.entries where run_id=r.id and not visible;
        delete from leaderboard_private.runs where id=r.id;
        removed := removed+1;
      end if;
    end loop;
    return jsonb_build_object('removed',removed,'expired',expired,'reaped',reaped);
  end if;

  rid := (p->>'id')::uuid;
  select board_id into board from leaderboard_private.runs where id=rid;
  select * into b from leaderboard_private.boards where id=board for update;
  select * into r from leaderboard_private.runs where id=rid for update;
  t := clock_timestamp();
  if not found or r.token_digest is distinct from p->>'digest' then return jsonb_build_object('error','INVALID_CAPABILITY'); end if;
  if r.expires_at<=t then return jsonb_build_object('error','RUN_EXPIRED'); end if;

  if p_op='claim' then
    select * into c from leaderboard_private.chunks where run_id=rid and sequence=(p->>'sequence')::bigint for update;
    if found and c.fingerprint is distinct from p->>'fingerprint' then return jsonb_build_object('error','SEQUENCE_CONFLICT'); end if;
    if c.receipt is not null then return leaderboard_private.response(r)||jsonb_build_object('receipt',c.receipt); end if;
    if (p->>'sequence')::bigint<r.next_sequence then return jsonb_build_object('error','RECEIPT_UNAVAILABLE'); end if;
    if r.status<>'active' or not b.verification then return jsonb_build_object('error','RUN_STATE'); end if;
    if r.next_sequence<>(p->>'sequence')::bigint or r.tick<>(p->>'startTick')::bigint or
      r.last_hash is distinct from p->>'previousHash' then return jsonb_build_object('error','HEAD_MISMATCH'); end if;
    if (p->>'endTick')::bigint > floor(extract(epoch from (t-r.activated_at))*60)+120 then
      return jsonb_build_object('error','TOO_EARLY');
    end if;
    if r.lease_until>t then return jsonb_build_object('error','VERIFICATION_BUSY'); end if;
    if (select count(*) from leaderboard_private.runs where board_id=b.id and lease_until>t)>=3 then
      return jsonb_build_object('error','VERIFICATION_BUSY');
    end if;
    insert into leaderboard_private.chunks(run_id,sequence,fingerprint,previous_hash,start_tick,end_tick,body)
      values(rid,r.next_sequence,p->>'fingerprint',r.last_hash,r.tick,(p->>'endTick')::bigint,p->>'body') on conflict do nothing;
    update leaderboard_private.runs set lease_id=gen_random_uuid(),lease_epoch=lease_epoch+1,
      lease_until=least(t+interval '10 seconds',expires_at),lease_head=leaderboard_private.head(r),pending_hash=p->>'fingerprint'
      where id=rid returning * into r;
    return leaderboard_private.response(r)||jsonb_build_object('checkpoint',r.checkpoint,
      'fence',jsonb_build_object('leaseId',r.lease_id,'epoch',r.lease_epoch,'head',r.lease_head,'fingerprint',r.pending_hash));
  end if;

  if p_op in ('commit','reject','release') then
    if not b.verification or r.status<>'active' or r.lease_id is distinct from (p->'fence'->>'leaseId')::uuid or
      r.lease_epoch is distinct from (p->'fence'->>'epoch')::bigint or r.lease_until is null or r.lease_until<=t or
      r.lease_head is distinct from p->'fence'->'head' or r.lease_head is distinct from leaderboard_private.head(r) or
      r.pending_hash is distinct from p->'fence'->>'fingerprint' then return jsonb_build_object('error','FENCE_LOST'); end if;
    if p_op='release' then
      update leaderboard_private.runs set lease_id=null,lease_until=null,lease_head=null where id=rid;
      return jsonb_build_object('released',true);
    elsif p_op='reject' then
      update leaderboard_private.runs set status='invalid',lease_id=null,lease_until=null,lease_head=null,
        review_after=t+make_interval(secs=>review_seconds) where id=rid;
      return jsonb_build_object('rejected',true);
    end if;
    select * into c from leaderboard_private.chunks where run_id=rid and sequence=r.next_sequence for update;
    if c.fingerprint is distinct from r.pending_hash or c.receipt is not null or c.end_tick<>(p->>'tick')::bigint or
      (p->>'nextSequence')::bigint<>r.next_sequence+1 then return jsonb_build_object('error','HEAD_MISMATCH'); end if;
    if (p->'checkpoint'->>'decodedBytes')::bigint not between 1 and 8388608 then return jsonb_build_object('error','VERIFIER_CAPACITY'); end if;
    if (p->>'gameOver')::boolean then
      update leaderboard_private.boards set completion_order=completion_order+1 where id=b.id returning * into b;
    end if;
    result := jsonb_build_object('sequence',c.sequence,'hash',c.fingerprint,'startTick',c.start_tick,
      'endTick',c.end_tick,'gameOver',(p->>'gameOver')::boolean,'committedAt',t);
    update leaderboard_private.chunks set receipt=result where run_id=rid and sequence=c.sequence;
    update leaderboard_private.runs set checkpoint=p->'checkpoint',checkpoint_revision=checkpoint_revision+1,
      next_sequence=next_sequence+1,tick=c.end_tick,last_hash=c.fingerprint,score=(p->>'score')::bigint,
      status=case when (p->>'gameOver')::boolean then 'replay_complete' else 'active' end,
      completed_at=case when (p->>'gameOver')::boolean then t else null end,
      completion_order=case when (p->>'gameOver')::boolean then b.completion_order else null end,
      expires_at=t+make_interval(secs=>case when (p->>'gameOver')::boolean then publication_seconds else active_seconds end),
      renew_after=t+make_interval(secs=>active_seconds::double precision/2),capability_revision=capability_revision+1,
      lease_id=null,lease_until=null,lease_head=null,pending_hash=null
      where id=rid returning * into r;
    return leaderboard_private.response(r)||jsonb_build_object('receipt',result);
  end if;

  if p_op='renew' then
    if r.status<>'active' then return jsonb_build_object('error','RUN_STATE'); end if;
    if (p->>'expectedRevision')::bigint>r.capability_revision then return jsonb_build_object('error','HEAD_MISMATCH'); end if;
    if (p->>'expectedRevision')::bigint=r.capability_revision then
      if r.renew_after>t then return jsonb_build_object('error','TOO_EARLY'); end if;
      update leaderboard_private.runs set expires_at=t+make_interval(secs=>active_seconds),
        renew_after=t+make_interval(secs=>active_seconds::double precision/2),capability_revision=capability_revision+1
        where id=rid returning * into r;
    end if;
    return leaderboard_private.response(r);
  elsif p_op='finish' then
    if r.next_sequence<>(p->>'nextSequence')::bigint or r.tick<>(p->>'tick')::bigint or
      r.last_hash is distinct from p->>'lastChunkHash' then return jsonb_build_object('error','HEAD_MISMATCH'); end if;
    if r.finish_receipt is not null then return leaderboard_private.response(r)||jsonb_build_object('result',r.finish_receipt); end if;
    if r.status<>'replay_complete' or r.lease_id is not null then return jsonb_build_object('error','RUN_STATE'); end if;
    result := jsonb_build_object('aiCredits',r.score,'completedAt',r.completed_at,'qualifies',leaderboard_private.qualifies(r),
      'boardRevision',b.revision::text,'checkedAt',t,'publishUntil',r.expires_at);
    update leaderboard_private.runs set status='verified',finish_receipt=result where id=rid returning * into r;
    return leaderboard_private.response(r)||jsonb_build_object('result',result);
  elsif p_op='publish' then
    name := btrim(p->>'nickname',' ');
    if name is null or p->>'nickname' ~ '[^A-Za-z0-9 .-]' or char_length(name) not between 1 and 16 then return jsonb_build_object('error','INVALID_NICKNAME'); end if;
    if r.publication_receipt is not null then
      if r.publication_receipt->>'nickname' is distinct from name then return jsonb_build_object('error','PUBLICATION_DECIDED'); end if;
      return leaderboard_private.response(r)||jsonb_build_object('publication',r.publication_receipt);
    end if;
    if r.status<>'verified' or not coalesce((r.finish_receipt->>'qualifies')::boolean,false) or not b.publication then
      return jsonb_build_object('error','RUN_STATE');
    end if;
    if leaderboard_private.qualifies(r) then
      insert into leaderboard_private.entries(run_id,board_id,nickname,score,completion_order) values(r.id,b.id,name,r.score,r.completion_order);
      update leaderboard_private.entries set visible=false where run_id in
        (select run_id from leaderboard_private.entries where board_id=b.id and visible order by score desc,completion_order,run_id offset 10);
      update leaderboard_private.boards set revision=revision+1 where id=b.id returning * into b;
      result := jsonb_build_object('outcome','published','nickname',name,'decidedAt',t,'boardRevision',b.revision::text);
    else
      result := jsonb_build_object('outcome','no_longer_qualifies','nickname',name,'decidedAt',t,'boardRevision',b.revision::text);
    end if;
    update leaderboard_private.runs set status='publication_decided',publication_receipt=result,
      review_after=t+make_interval(secs=>review_seconds) where id=rid returning * into r;
    return leaderboard_private.response(r)||jsonb_build_object('publication',result);
  end if;
  return jsonb_build_object('error','BAD_REQUEST');
end;
$$;
alter function public.fh_private_rpc(text,jsonb) owner to fh_leaderboard_owner;
revoke all on function public.fh_private_rpc(text,jsonb) from public, anon, authenticated;
grant execute on function public.fh_private_rpc(text,jsonb) to service_role;
revoke create on schema public from fh_leaderboard_owner;
