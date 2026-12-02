create function leaderboard_private.retain_departed_leader() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update leaderboard_private.runs
    set review_after=greatest(review_after,clock_timestamp()+make_interval(secs=>review_seconds))
    where id=old.run_id;
  return null;
end;
$$;
alter function leaderboard_private.retain_departed_leader() owner to fh_leaderboard_owner;
revoke all on function leaderboard_private.retain_departed_leader() from public, anon, authenticated, service_role;

-- A departure starts retention even when the publication/capability expired long ago.
-- Cover eviction and operator removal through the same invariant.
create trigger fh_retain_hidden_leader after update of visible on leaderboard_private.entries
  for each row when (old.visible and not new.visible)
  execute function leaderboard_private.retain_departed_leader();
create trigger fh_retain_removed_leader after delete on leaderboard_private.entries
  for each row when (old.visible)
  execute function leaderboard_private.retain_departed_leader();
