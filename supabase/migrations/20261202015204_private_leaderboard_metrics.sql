grant create on schema public to fh_leaderboard_owner;
create function public.fh_private_metrics() returns jsonb
language sql security definer set search_path = '' as $$
select jsonb_build_object(
  'at',clock_timestamp(),'databaseBytes',pg_database_size(current_database()),
  'relationBytes',(select coalesce(sum(pg_total_relation_size(c.oid)),0) from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='leaderboard_private' and c.relkind='r'),
  'walBytes',(select wal_bytes from pg_stat_wal),'walLsn',pg_current_wal_lsn(),
  'vacuumSettings',jsonb_build_object('threshold',current_setting('autovacuum_vacuum_threshold'),
    'scaleFactor',current_setting('autovacuum_vacuum_scale_factor'),'napTime',current_setting('autovacuum_naptime')),
  'tables',(select jsonb_agg(jsonb_build_object('name',c.relname,'heapBytes',pg_relation_size(c.oid),
    'indexBytes',pg_indexes_size(c.oid),'totalBytes',pg_total_relation_size(c.oid),
    'toastBytes',case when c.reltoastrelid=0 then 0 else pg_total_relation_size(c.reltoastrelid) end,
    'deadRows',s.n_dead_tup,'liveRows',s.n_live_tup,'autovacuumCount',s.autovacuum_count,'lastAutovacuum',s.last_autovacuum,
    'toastDeadRows',ts.n_dead_tup,'toastAutovacuumCount',ts.autovacuum_count,'toastLastAutovacuum',ts.last_autovacuum,
    'settings',c.reloptions))
    from pg_class c join pg_namespace n on n.oid=c.relnamespace
    left join pg_stat_all_tables s on s.relid=c.oid left join pg_stat_all_tables ts on ts.relid=c.reltoastrelid
    where n.nspname='leaderboard_private' and c.relkind='r'),
  'runs',(select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'status',r.status,'sequence',r.next_sequence,
    'tick',r.tick,'score',r.score,'checkpointHash',r.checkpoint->>'sha256','codec',r.checkpoint->>'codec',
    'decodedBytes',r.checkpoint->'decodedBytes','storedBytes',pg_column_size(r.checkpoint),
    'encodedCharacters',length(r.checkpoint->>'data'),'expiresAt',r.expires_at,'reviewAfter',r.review_after,
    'capabilityRevision',r.capability_revision,'completionOrder',r.completion_order,
    'leader',exists(select 1 from leaderboard_private.entries e where e.run_id=r.id and e.visible))), '[]'::jsonb)
    from leaderboard_private.runs r),
  'acceptedChunks',(select count(*) from leaderboard_private.chunks where receipt is not null),
  'evidenceBytes',(select coalesce(sum(octet_length(body)+octet_length(receipt::text)),0) from leaderboard_private.chunks),
  'leaders',(select count(*) from leaderboard_private.entries where visible),
  'publicAdmission',(select coalesce(bool_or(public_admission),false) from leaderboard_private.boards)
);
$$;
alter function public.fh_private_metrics() owner to fh_leaderboard_owner;
revoke all on function public.fh_private_metrics() from public,anon,authenticated;
grant execute on function public.fh_private_metrics() to service_role;
revoke create on schema public from fh_leaderboard_owner;
