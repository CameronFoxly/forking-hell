-- Validate inside the existing fenced subtransactions so malformed stale
-- completions still return FENCE_LOST and cannot affect current work.
do $migration$
declare
  definition text:=pg_get_functiondef('public.fh_leaderboard_rpc(text,jsonb)'::regprocedure);
  entry_guard text:=$old$  if p_op in ('activate_commit','commit') and (
    p->'checkpoint' is null or jsonb_typeof(p->'checkpoint')<>'object' or
    p->'checkpoint'->>'codec' is distinct from 'gzip-base64' or
    coalesce(p->'checkpoint'->>'decodedBytes','') !~ '^[0-9]{1,8}$') then
    return jsonb_build_object('error','VERIFIER_CAPACITY');
  end if;
$old$;
  activation text:=$old$      perform leaderboard_private.settle_budget(r.id,r.lease_id,octet_length((p->'checkpoint')::text));$old$;
  completion text:=$old$      perform leaderboard_private.settle_budget(r.id,(p->'fence'->>'leaseId')::uuid,octet_length((p->'checkpoint')::text));$old$;
  guard text:=$new$      if p->'checkpoint' is null or jsonb_typeof(p->'checkpoint')<>'object' or
        p->'checkpoint'->>'codec' is distinct from 'gzip-base64' or
        coalesce(p->'checkpoint'->>'decodedBytes','') !~ '^[0-9]{1,8}$' then
        raise exception 'Invalid checkpoint envelope' using errcode='P0B02';
      end if;
$new$;
begin
  if length(definition)-length(replace(definition,entry_guard,''))<>length(entry_guard) or
    length(definition)-length(replace(definition,activation,''))<>length(activation) or
    length(definition)-length(replace(definition,completion,''))<>length(completion) then
    raise exception 'Unexpected output-guard dispatcher definition';
  end if;
  definition:=replace(definition,entry_guard,'');
  definition:=replace(definition,activation,guard||activation);
  definition:=replace(definition,completion,guard||completion);
  execute definition;
end;
$migration$;
