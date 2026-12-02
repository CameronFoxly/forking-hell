begin;
set local application_name='fh-budget-hold';
set local statement_timeout='15s';
set local lock_timeout='3s';
do $$
begin
  perform 1 from leaderboard_private.service_controls where id for update;
  update leaderboard_private.service_controls set egress_used_bytes=egress_limit_bytes-1000 where id;
  if not leaderboard_private.charge_budget(1000,0) or leaderboard_private.charge_budget(1,0)
    then raise exception 'Last transfer allowance was overspent'; end if;
  perform pg_sleep(8);
end;
$$;
rollback;
select 'holder consumed last allowance without overspending; rolled back' as result;
