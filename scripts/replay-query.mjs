export function replayQuery(runId) {
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(runId)) throw new Error('Provide one UUID run ID');
  return `with selected as materialized (
  select r.id,r.ruleset,r.seed,r.completed_at,r.checkpoint,r.next_sequence,r.tick,r.last_hash,r.score
  from leaderboard_private.runs r where r.id='${runId}'::uuid
), sized as materialized (
  select count(*) as count, coalesce(sum(octet_length(to_jsonb(c.body)::text)
    + octet_length(coalesce(c.receipt,'null'::jsonb)::text) + 512),0) as bytes
  from leaderboard_private.chunks c join selected r on r.id=c.run_id
)
select case
  when r.completed_at is null or r.checkpoint is null then jsonb_build_object('error','Completed evidence is unavailable or has expired')
  when s.count<>r.next_sequence then jsonb_build_object('error','Missing accepted chunks')
  when s.count>100000 or s.bytes>62914560 then jsonb_build_object('error','Evidence exceeds the local export safety limit')
  else jsonb_build_object(
    'schema','fh-admin-replay-1','protocol',1,'runId',r.id,'ruleset',r.ruleset,
    'verifierSha256',v.artifact_sha256,'seed',r.seed,'nickname',e.nickname,
    'result',jsonb_build_object('aiCredits',r.score,'tick',r.tick,'nextSequence',r.next_sequence,
      'lastChunkHash',r.last_hash,'checkpointSha256',r.checkpoint->>'sha256',
      'checkpointBytes',(r.checkpoint->>'decodedBytes')::integer,'completedAt',r.completed_at),
    'chunks',(select jsonb_agg(jsonb_build_object('sequence',c.sequence,'previousHash',c.previous_hash,
      'fingerprint',c.fingerprint,'body',c.body,'receipt',c.receipt) order by c.sequence)
      from leaderboard_private.chunks c where c.run_id=r.id))
  end as replay
from selected r cross join sized s join leaderboard_private.rulesets v on v.id=r.ruleset
left join leaderboard_private.entries e on e.run_id=r.id;`;
}
