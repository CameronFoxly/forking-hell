-- Patch the applied dispatcher without repeating its unrelated lifecycle branches.
-- Refuse migration drift rather than silently leaving the guard absent.
do $migration$
declare
  definition text:=pg_get_functiondef('public.fh_leaderboard_rpc(text,jsonb)'::regprocedure);
  expected text:=$old$begin
  if not leaderboard_private.charge_budget(0,0) then$old$;
  guarded text:=$new$begin
  if p_op in ('activate_commit','commit') and (
    p->'checkpoint' is null or jsonb_typeof(p->'checkpoint')<>'object' or
    p->'checkpoint'->>'codec' is distinct from 'gzip-base64' or
    coalesce(p->'checkpoint'->>'decodedBytes','') !~ '^[0-9]{1,8}$') then
    return jsonb_build_object('error','VERIFIER_CAPACITY');
  end if;
  if not leaderboard_private.charge_budget(0,0) then$new$;
begin
  if position(expected in definition)=0 or
    length(definition)-length(replace(definition,expected,''))<>length(expected) then
    raise exception 'Unexpected automatic-budget dispatcher definition';
  end if;
  execute replace(definition,expected,guarded);
end;
$migration$;
