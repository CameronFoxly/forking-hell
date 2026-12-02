begin;
set local application_name='fh-budget-wait';
set local statement_timeout='15s';
set local lock_timeout='12s';
do $$
declare started timestamptz:=clock_timestamp();
begin
  if not leaderboard_private.charge_budget(1,0) then raise exception 'Post-rollback allowance missing'; end if;
  if clock_timestamp()-started<interval '2 seconds' then raise exception 'Reservation did not overlap'; end if;
end;
$$;
rollback;
select 'reservation waited for holder transaction; rolled back' as result;
