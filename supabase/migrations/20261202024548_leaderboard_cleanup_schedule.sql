create extension if not exists pg_cron with schema pg_catalog;
select cron.schedule('fh-leaderboard-cleanup','* * * * *',$job$
  set statement_timeout='5s';
  select public.fh_leaderboard_cleanup();
  delete from cron.job_run_details
    where jobid=(select jobid from cron.job where jobname='fh-leaderboard-cleanup')
      and end_time<clock_timestamp()-interval '7 days';
$job$);
