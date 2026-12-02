# Validation

## Capacity, run departure and player-facing copy

The public launch baseline is `964bf64`, deployed to Pages with the global leaderboard enabled on December 2, 2026. Earlier sections below preserve historical pre-release/private acceptance evidence, not the current public flags. This follow-up was validated locally before deployment; no live migration, flag/counter change, server deploy, Pages push or itch upload was used for its validation.

Focused client/API tests cover ten consecutive replacements, header-only authenticated exit, duplicate exits, delayed activation/chunk/preparation responses, keepalive transport, unchanged held-pause renewal, exact-prefix worker retries/backoff and bounded local fallback. The requested final warning is exactly "Our leaderboard server limit has been reached. Your score for this run will remain local." Player-facing form/column/status text uses Name, while internal `nickname` fields and guest-name validation are unchanged.

`supabase/tests/run_abandonment.sql` executes ten repeated prepare/activate/exit/complete transaction cases and separately verifies ten concurrent active slots with only two worker leases, immediate active-slot reuse, wrong-run/capability/board rejection, late-work fencing, duplicate-exit no-ops, terminal leader preservation, accepted receipts/checkpoints/review retention, metered exit with no refunds and minute-versus-monthly limit categories. Final inspection caught premature worker-slot reuse on abandonment: regressions now require the still-running worker to remain counted, reject a mismatched acknowledgement and allow reuse only when the matching worker returns (or its existing lease expires). The existing `lifecycle.sql` and `automatic_budgets.sql` regressions also pass against the full migration composition.

SQL validation used an isolated in-memory PGlite PostgreSQL engine installed only in session files after local `psql` was unavailable. Fixtures are synthetic and rolled back; no real records/counters or hosted traffic are involved. It proves PostgreSQL transaction/fence behavior, not multi-connection scheduling, hosted capacity or canonical replay of the synthetic SQL checkpoint. The unchanged pg_cron scheduling migration is omitted locally. Repeat the SQL files only in a local test database with the existing migrations and registered synthetic fixtures, never against public scoring data.

Forty-five focused tests pass with `npx vitest run tests/leaderboard.test.ts tests/leaderboard-api.test.ts tests/leaderboard-client.test.ts tests/results-layout.test.ts tests/preferences.test.ts`. Strict TypeScript, unchanged ranked rules/34 visibility masks, both Pages/itch builds and `node scripts/check-replay-distribution.mjs` pass. The local-only inspector, private exports and privileged dependencies remain absent from both distributions. No replacement ZIP was packaged before review.

Four Chromium/WebKit checks pass across `tests/leaderboard-lifecycle.spec.ts` and `tests/leaderboard-capacity.spec.ts`. Each engine performs ten real client/game starts through restart/menu, confirms pause/blur/hidden/BFCache do not release authority, naturally finishes the last run, compares canonical replay credits and submits a Name through an entirely local intercepted API. The final form checks unscrolled input/Submit visibility and hit targets at 402x874/DPR3 with a modeled 200px visual viewport and 40px offset. Warning checks assert the exact sentence appears once, is not clipped, has a reachable 44px dismissal target at desktop, 320px portrait and a 200px visual viewport, and leaves local movement working. All Supabase requests are intercepted; no public test score is created. Run against the local game preview with `PREVIEW_URL=http://127.0.0.1:4173 npx playwright test tests/leaderboard-lifecycle.spec.ts tests/leaderboard-capacity.spec.ts --project=chromium --project=webkit --workers=1`.

Early browser fixtures incorrectly inferred the initial intro state, used DPR1 below the game's supported pixel-canvas size and overloaded software Chromium with desktop DPR3 tracing. The final fixtures observe actual intro visibility, use supported DPR3/mobile raster, disable recording overhead and allow bounded natural game-over time without changing simulation or weakening the minimum-size guard. Final repeated-play checks passed in 59.4s/25.8s; the final warning checks passed in 13.5s/4.4s. These are local browser and modeled visual-viewport checks, not new physical-phone, actual OS-keyboard or hosted-concurrency acceptance.

## Horizontal main-menu actions

Start the game, Tutorial and High scores now share one horizontal row at every supported size, with unchanged labels/DOM focus order and at least 44px touch targets. Online status is separately visible below the row, including narrow containers. The change only groups the existing controls and replaces their presentation rules; nickname/results behavior, gameplay, replay and backend are unchanged.

Eight focused Chromium/WebKit checks pass at 1280x800 desktop, 844x390 landscape, 402x874 portrait and 320x740 narrow portrait (touch cases use DPR3). They assert same-row bounds, no text overflow, corner hit tests, target dimensions, separate status, Tab/arrow ordering, Tutorial/High scores opening and return focus, and actual Start activation by keyboard/touch. Remote API requests are blocked in these layout checks. The first pass caught an obsolete small-container rule hiding status; it was removed rather than weakening the assertion. Run with `npx playwright test tests/menus.spec.ts --grep 'main menu keeps three actions' --project=chromium --project=webkit`.

The parent subsequently reported successful native iPhone 17 nickname entry in portrait and landscape with Submit reachable, plus Safari opening. This closes the tested native nickname-flow gate; it does not establish a Safari network fix or exhaustive Safari interaction coverage. Bounded review of the preceding nickname delta passed, and the user explicitly approved Pages/source/global-leaderboard release and the matching game-only ZIP after this menu adjustment. Itch upload is not included.

## Portrait Name-entry layout correction (released)

Native iPhone 17 testing of the temporary simulated phone preview passed landscape but found Submit below the visible portrait area. The original automated clicks scrolled the control into view, so those checks did not establish initial discoverability. Chromium and WebKit reproduced clipping at 402x874/DPR3 with the test banner removed: Submit ended around y707, outside the 163px-high CRT aperture ending around y519.

Narrow or keyboard-constrained results now fit the intersection of the game region and visual viewport, outside the fixed-aspect CRT aperture. Normal landscape/desktop placement is unchanged. The compact panel respects safe-area insets, scrolls summary/field content separately from the nickname actions, and responds to viewport resize/pan, browser scroll, keyboard dismissal and orientation changes. Short layouts put actions alongside the input. Closing the form removes the short-layout class before restoring focus to Run it back.

Three focused geometry tests and strict TypeScript pass. The opt-in `tests/nickname-layout.spec.ts` passes in Chromium and WebKit against the isolated, no-network phone fixture. It checks unscrolled input/Submit hit targets and 44px dimensions before clicking, portrait keyboard viewports of 330px and 200px with vertical offsets, landscape/190px keyboard, invalid-name feedback, touch submission, dismissal and focus restoration. The first run exposed the synchronous focus/class timing defect; the final run passes both browsers. Screenshots model visual-viewport changes, not an actual OS keyboard.

Run the browser check only against an explicitly authorized simulated fixture, never a live scoring service: `NICKNAME_LAYOUT_URL=http://<approved-lan-host>:4176/ PREVIEW_URL=http://<approved-lan-host>:4176/ npx playwright test tests/nickname-layout.spec.ts --project=chromium --project=webkit --workers=1`. The fixture/build hooks remain outside the repository and distributions; production has no synthetic qualification path.

The isolated LAN preview was refreshed for native retest, subsequently accepted as recorded above. Local Chromium/WebKit HTTP navigation succeeded; the earlier handset Safari progress-bar hang's cause remains unexplained, and hiding the scheme was not evidence of an HTTPS upgrade. The narrow server keeps no access logs, so historical request arrival is unknown. No firewall, router, exposure or provider changes were made. The earlier `a86eb633` candidate remains a preserved historical artifact, not the release candidate.

## Local admin replay inspector

The read-only export query retrieved retained acceptance run `aa7c4579-ccf4-4060-842c-780602a99813` without changing records or grants. The documented snapshot-import command validated its three accepted chunks/hash links/receipts and wrote a mode-0600 private export outside the repository. Local visual playback reproduced all 712 ticks, 36 AI Credits and the exact 36,783-byte terminal checkpoint hash recorded below. No database or run capability is present in the export or viewer.

Four focused inspector tests cover per-tick versus whole-chunk checkpoint parity, nested branches/merges/reverse motion, ordered control-only pause/reset/effects boundaries, malformed/unknown/truncated or secret-bearing exports, input corruption and terminal-score mismatch. The ten existing canonical replay tests also pass. Strict typing and unchanged rules/visibility checks pass. Both static game builds exclude inspector/export markers and private files; the ZIP packager now enforces the same check. No replacement ZIP was generated.

The bounded Chromium desktop inspection passed in 12.8 seconds and covers opening actual retained evidence, play/pause, nominal speed selection, keyboard and single-tick controls, restart, exact terminal match, malformed/missing-chunk/unsupported-version rejection and untrusted nickname text. No external-origin requests occur; Phaser's same-origin in-memory blob artwork is not a network transfer. The initial browser assertion incorrectly classified those local blob URLs as external and was corrected to compare URL origins. A first unit assertion incorrectly expected the right-only travel fixture to reverse; reverse coverage belongs to the existing fork fixture. Neither correction changed runtime behavior. The normal game separately booted with the extracted shared art loader and accepted real movement with no page errors.

The exported file is 2,435 bytes, mode 0600, with no credential/digest/private configuration or executable-verifier fields. A deliberately misnamed copy in a temporary packaging-test directory was rejected by the distribution guard and removed. The actual private export remains outside the repository. No privileged library was added.

The local server remains on loopback port 4175; existing game preview 4173 is preserved. Screenshot and private evidence are in session `files/replay-viewer/`. This is a desktop check, not physical-handset acceptance. Direct psql transport was not live-tested (no local psql/operator connection); the actual privileged SQL-tool snapshot workflow was. Hosted automatic-budget runtime, default deployment and disabled public flags are unchanged.

The independent viewer review identified a path-containment bypass for repository descendants named `..operator` and `..exports`. Ten synthetic CLI regressions (`npx vitest run tests/replay-export.test.ts`) now pass: both credential paths and the destination reject these descendants and symlinks resolving back inside before psql spawn or output creation; root/ordinary descendants remain rejected; real external paths and external-target symlinks succeed with mode-0600, exclusive-create output. Six cases reproduced the bypass before the separator-aware shared predicate was applied. A temporary fake psql returned synthetic evidence; no real credentials, private exports or hosted traffic were used. Fixtures were removed, strict TypeScript/diff checks passed, and both existing local previews remained responsive.

## Automatic-budget real-client acceptance

Independent review of `16b4596` reported no high-confidence findings. One Chromium run then completed the real hosted prepare/activate/three-chunk/game-over/finish/nickname path on December 2, 2026 at 05:09 UTC, without mocked successes, edited state or counter resets. The existing right-only controller naturally ended at tick 712 with 36 AI Credits. Local replay matched the complete hosted terminal checkpoint byte for byte: 36,783 decoded bytes, SHA-256 `3a2dcc710af1b7429db650be12fbfd6ae0773739f97b196e15ef7b32e91d1100`. Its three immutable receipts matched client observations.

Eight logical requests (including one readiness board read), four settled leases and 4,200 weighted work units increased estimated transfer from 250,065,536 to 251,469,900 bytes: exactly 1,404,364 bytes. Metadata/input charges total 263,450 bytes. Each lease reserved 36,000,000 output bytes before work; activation/three chunk commits refunded 35,997,088 / 35,989,990 / 35,982,078 / 35,969,350 bytes respectively. Actual stored checkpoint JSON sizes were 1,456 / 5,005 / 8,961 / 15,325 bytes. These differ from local gzip sizes, so reconciliation uses the hosted ledger and final stored size, not assumed compressor identity or billed-egress claims.

The live dispatcher exactly matches final migration composition (trimmed source SHA-256 `0b60dbc66863eba84f95e6c6767020e980f7e1b58f77d6f7439c6c3575d16994`); the manual-quota column is absent. Effective anonymous/authenticated schema/function permissions deny every inspected private/helper RPC; the intended public dispatcher is service-only. All six earlier leaders and their complete evidence/15 receipts remain unchanged; the new isolated acceptance leader retains three receipts. `global-v1` has zero runs, entries and chunks.

Acceptance version 4 was immediately retired: all flags false, default version 5 deployed, source hash independently read back as `63dc6d07c3ff05f5ec2c4685984032df71f65c1860c1052cd5ed6998dcb1b3ce`; provider bundle `26269715d4ba0ee21efea6f2a2156099688be6565ac1db50ba919379934c273d`. The temporary credential/proxy/helper are removed; user preview 4173 is preserved. `tests/leaderboard-budget-live.spec.ts` is opt-in and requires a separately approved acceptance window. Sanitized evidence is in session `files/budget-live/`. This tests real reservation/refund composition, not sustained capacity or a physical handset. Public release still requires approval; the newly requested local replay viewer is a separate prerequisite.

## Automatic service-budget delta (private)

Daily operator quota attestation is removed, not per-run authentication or paused capability renewal. The forward automatic-budget migration and two narrow forward output-guard corrections are applied to the same Free project. No applied migration was rewritten. `leaderboard` version 3 uses the acceptance-disabled static build (94,519 bytes, source SHA-256 `63dc6d07c3ff05f5ec2c4685984032df71f65c1860c1052cd5ed6998dcb1b3ce`). All board admission/verification/publication switches remain false; the global board is empty. No push, game release, ZIP replacement or itch upload occurred.

The final rollback-only `supabase/tests/automatic_budgets.sql` passed at December 2, 2026 04:51:39 UTC. It covers byte/work exhaustion independently, arithmetic bounds, UTC rollover and one-hour carry/pruning, backward-clock refusal, public preparation without manual attestation, denied work without a lease, actual variable-state reservations, successful settlement exactly once, activation/receipt retry accounting, failed/released and stale-worker fencing, rejected replay charges, malformed output rejection, and prepaid completion after rollover/exhaustion without a new-period refund. These are database transaction fixtures using an already-verified checkpoint, **not additional legal-play or larger-state feasibility evidence**.

The added malformed-output case initially exposed settlement of JSON `null`. The first forward guard rejected it, but a lifecycle rerun then caught changed error precedence for stale activation completions. A second forward correction moved validation inside the existing fenced subtransactions. Both budget and lifecycle regressions now pass; invalid output cannot mutate/refund current work, and stale completions still return `FENCE_LOST`. Scheduled/legacy departure-retention coverage also passed with the budget migration. No fixture changes persisted.

A real concurrent rollback test at 04:40:52 UTC observed reservation PID 33109 blocked on holder PID 33013 (`Lock/transactionid`), while the holder consumed its last 1,000 test bytes and denied the next byte. The waiting reservation proceeded only after rollback restored allowance. This demonstrates transaction serialization, not a simultaneous committed load benchmark. Before/after snapshots at 04:41:43 and 04:51:48 matched the complete entry/checkpoint/ordered-input/receipt checksums for all six retained leaders (15 receipts). The scheduled cleanup function remained byte-identical.

Forty-two focused API/client/transport/replay/preferences tests, strict types/rules and both Pages/itch builds pass. Desktop and touch failure-injection browser checks show the visible "Server limit reached. Try again later" notice and board error while real local movement continues without late promotion. They inject failure responses, not successful hosted preparation. The deployed normal path separately returned empty board 200, closed prepare 503 and retired acceptance 503; no acceptance capability or hosted replay campaign was created for this delta.

At the final SQL observation, estimates were 250,065,536 transfer bytes (250 MB reserve plus two 32 KiB live requests) and zero replay-work units. Database allocation was 13,113,011 bytes. This is not provider-billed egress or physical disk/WAL usage. The 2.5 GB/10-million-unit ceilings, uncertainty reserve, state-weighted charging, retained evidence and unchanged two-active/two-lease limits are documented in [operations](DEPLOYMENT.md#leaderboard-operations).

The automatic-budget delta still requires independent review. Public activation/release approval, acceptance of the bounded capacity envelope/uncertainty and physical-handset keyboard acceptance remain separate gates. Native handset testing remains unavailable, not passed. The previous integrated review applies to `b1780a3`, not automatically to this delta. Exact sanitized SQL responses, file hashes, overlap, deployment and HTTP observations are in session `files/automatic-budget/`.

## Integrated leaderboard private acceptance

The normal static `leaderboard` service, real browser client and compact menu/results UI now work end to end in the designated Free project. No request-uploaded verifier wrapper is used. Public admission, verification and publication remain off; Pages, the delivered ZIP and itch are unchanged.

Real Chromium desktop and DPR3 touch flows obtained server seeds, preserved the visible menu world, activated, submitted legal fixed-step input, reached authoritative game over, qualified and published nicknames. Four completed acceptance runs retained scores 38, 33, 4 and 4; the public board stayed empty. Deliberately losing successful activation and chunk responses recovered through identical retries, without duplicate replay. Native editing/composition, validation, focus restoration, cache invalidation and stale-on-error behavior passed. Desktop, landscape and portrait automation reached the controls, but locator auto-scrolling did not establish initial portrait visibility. The subsequent native finding and correction above supersede that layout conclusion; physical soft-keyboard acceptance remains outstanding.

Requests from the **actual** Pages origin and live itch iframe origin read the empty public board (200), observed closed preparation (503) and read invalid-capability errors (401). No cross-site cookies or Authorization/apikey headers were used. This verifies deployed CORS without activating the public board or uploading a new game build.

The 03:02-03:20 UTC observation window on December 2, 2026 contains 86 normal-service handler events, all in `us-east-1`. Across 17 chunk responses, including receipt retries, handler median/p95/maximum were 154.7/250.5/255.9ms. Maximum restore/replay/pack compute was 38.9ms, compression 2.5ms and decompression 5.0ms. Twelve checkpoint commits occurred; claim responses peaked at 14,526 bytes with no HTTP compression. These short browser runs are **not** larger-state evidence than the earlier legal workload. Seven worker shutdowns reported at most 244ms cumulative CPU and 13,017,899 bytes total memory, not continuous RSS or peak guarantees.

A genuine concurrent renewal/cleanup test confirmed lock overlap: cleanup PID 25605 waited on renewal PID 25607 after the original capability deadline. Renewal advanced revision 1 to 2; cleanup then observed the later expiry and preserved the authoritative checkpoint. The forward departure-retention migration also passed the expired-visible-leader displacement regression, retaining checkpoint, inputs and receipts until the refreshed review deadline. Lifecycle rollback tests cover disabled admission, one-time preparation, audience isolation, activation fences, expiry and cleanup. The later automatic-budget revision above replaces the former manual-quota gate.

The final independent review of `b1780a3` reported no high-confidence candidate-code security blockers and identified a remaining regression-coverage gap: the original departure test called only legacy cleanup. At December 2, 2026 03:50:28 UTC, the extended rollback-only `supabase/tests/departure_retention.sql` passed the same displacement case against both the actual scheduled `public.fh_leaderboard_cleanup()` and legacy cleanup. Both preserve the exact checkpoint and complete accepted input/receipt rows immediately after displacement, retain an existing later deadline, and remove departed evidence once its test-only review deadline becomes eligible. The active cron target was verified; before/after leader-evidence checksums and counts match exactly, with all admission/write flags still off. This follow-up changed only tests/documentation, not runtime or migrations.

Hash-only searches of 366 available gateway/function/database/pooler and other log events found no complete operator/two current run capabilities or their 6/8/12-character prefixes. Coverage includes real preparation responses, accepted requests, retries and rejected requests, not inaccessible provider logs or transformed fragments. A temporary capability had earlier appeared in a local Playwright forwarding exception; that run was revoked, and the harness now emits only a sanitized forwarding error. Private browser traces/video remain disabled.

After acceptance, all three boards' write/admission flags were disabled, the static function was redeployed with acceptance removed, and the old operator capability received 503. The public board still returned 200 with no rows. The loopback proxy stopped and temporary credentials/upload extension were removed. Both original diagnostic leaders retain their checkpoints and six receipts; the four acceptance leaders retain their checkpoints and nine receipts, isolated from the launch board. Minute cleanup recorded 35 successful runs and no failures at the sampled boundary. Database allocation was 12,719,795 bytes; private relations 933,888 bytes; no replication slots or recorded deadlocks. These are allocation observations, not physical free disk/WAL or authoritative billed usage.

The coordinator subsequently obtained a read-only signed-in provider dashboard snapshot, received December 2, 2026 at 03:42 UTC. Organization usage (All projects, December 1-January 1) showed Free, no quota exceeded, database 0.028/0.5 GB (6%), Edge invocations 56/500,000 and egress 0/5 GB. Infrastructure showed Nano, disk 0.31/2 GB used (16%), database 26.9 MB, WAL 128 MB and system 167.6 MB. The UI states that Free overages are restricted rather than billed and reporting can lag up to one hour. These readings replace dashboard unavailability, but their rounded zero/counts visibly omit known probe traffic; they are not exact current totals or a production-cost model. [Operations](DEPLOYMENT.md#leaderboard-operations) retains database headroom and a reporting-delay/unreflected-traffic reserve. No settings or admission flags changed.

Thirty-five focused unit checks, strict types and both static builds pass. Ten additional desktop/touch continuity, focus and tutorial checks pass after awaiting the newly asynchronous menu preparation; three existing keyboard/pause/game-over regressions also pass. The publication test covers an old board response arriving after publishing, which must not become freshly cached. All eight production cases pass across the Pages and itch builds, including touch sandboxed-iframe reruns with startup waits that include the bounded four-second preparation. These checks serve the built directories directly, not a newly packaged or replacement ZIP.

**Integrated review and its focused cleanup follow-up are complete; public launch is not approved.** Remaining gates are conservative usage/admission reconciliation against the delayed provider snapshot, a sustained/larger-state capacity decision and real mobile soft-keyboard acceptance, followed by explicit release approval. Native handset testing is genuinely unavailable here and remains untested, not covered by the emulator results. The existing 8 MiB state guard is unchanged and remains unproven as hosting capacity. No gameplay-age, distance or renewal cap was introduced. Session `leaderboard-acceptance/` retains sanitized flows, actual-origin CORS results, operational evidence, `scheduled-cleanup-retention.json` and responsive screenshots.

## Private leaderboard transactions (not released)

This earlier reusable backend slice added service-only fenced claim/commit/reject/release, immutable input receipts, sliding capability renewal, completion-ordered top-ten publication, bounded cleanup, and lossless checkpoint transport. At that stage there was no public preparation, board endpoint, browser integration or UI. The integration evidence above supersedes that limitation; public activation remains off.

A 772.9-second experiment in the designated Supabase Free project completed **132 Edge requests and 102 exact checkpoint matches**: two 24-chunk identity/gzip cycles plus two real terminal replays. The inputs come from the previously frozen legal journey, not another frontier search. Both regions replay the same states, up to 235,602 decoded bytes. The separately retained runnable verifier also reproduces the terminal state in local Deno. Extracting the shared chunk preflight changes the source-derived ruleset identity; the builder explicitly retags recorded chunk headers and verifies the entire unchanged original simulation state.

| Transport / Edge region | Median complete handler wall time | p95 | Maximum |
|---|---:|---:|---:|
| Identity / us-west-1 | 1,002ms | 1,639ms | 1,848ms |
| Identity / us-east-1 | 300ms | 414ms | 1,102ms |
| Gzip-base64 / us-west-1 | 870ms | 1,420ms | 1,504ms |
| Gzip-base64 / us-east-1 | 232ms | 396ms | 941ms |

These include both real RPCs, restore/replay and serialization, but exclude the diagnostic module-upload wrapper. Client round trips include that wrapper and routing: aligned gzip has 795ms median, 3,404ms p95 and 4,316ms maximum; an aligned identity request takes 8,670ms despite much shorter handler execution. Do not equate server processing with a guaranteed network deadline. Maximum gzip compute wall time is 208.3ms, compression 24.8ms and decompression 17.7ms. Twenty-four worker shutdowns report `EarlyDrop`, at most 1,185ms cumulative worker CPU and 25.6MB total memory; sampled heap reaches 18.4MB. RSS is unavailable, not zero.

With HTTP response compression absent, measured plateau claim bodies fall from a median **260,445 bytes to 79,680 bytes** with explicit gzip-base64, a 69.4% reduction. Canonical decoded hashes remain identical. Sixty reads at those plateau sizes would contribute 15.63MB versus 4.78MB of database-to-Edge response bodies; that is not a whole-service billed-egress estimate. Accepted receipt retries return the small receipt without replay or checkpoint transfer. All-direction diagnostic transfer is estimated at 43.26MB including module uploads, RPC requests/responses and a header allowance; actual organization billing is not exposed by this experiment.

Allocated private relations peak at 1,785,856 bytes in cycle one and 1,679,360 in cycle two, then settle at 679,936 after normal cleanup/autovacuum while retaining both leaders. The runs heap is vacuumed three times and its TOAST relation ten times; no manual vacuum or vacuum-setting changes are used. Global WAL increases by 8.83MB during the measured window, including metadata operations, small rollback-only SQL fixtures and background activity. Final database size is 12.14MB, with no replication slots, pending lock waiters or recorded deadlocks. These are bounded observations, not steady-state allocation or physical WAL/disk guarantees.

Receipt conflicts, wrong-run credentials, expired renewal, renewal retry, real terminal/publication races and live/leader preservation pass. The rollback-only SQL suites additionally cover six stale success/failure/release fences, expired takeover, pending-fingerprint immutability, qualification rechecks and completion-order ranking. Ranking fixtures reuse a verified terminal checkpoint and its actual score; they are not new gameplay evidence. A native parallel renewal/cleanup dispatch preserves the renewed row, but does not demonstrate a blocked overlapping lock wait.

Hash-only searches of 424 available gateway/function/database/pooler log events find no complete operator/run credential or ten-character prefix. Coverage includes actual credential-bearing fixture responses, accepted requests, retries and rejection paths, but not inaccessible provider logs or transformed/shorter secret fragments. The probe is retired behind JWT validation and an unconditional 410 handler; its old credential receives 401. Verification/publication flags are off, temporary secrets are deleted, and both private fixture leaders retain their full checkpoint, all six accepted chunks/receipts, and the compiled verifier.

**Decision: continue bounded private backend development with gzip and region-aligned execution; do not activate publicly.** Two simultaneous runs at the observed ten-second cadence fit this workload. Larger/sustained states, actual organization quota headroom and billed egress, realistic admission/retention budgets, the normal unwrapped transport, full browser lifecycle/CORS and public release approval remain gates. The 512KiB planning profile is still unmeasured; the existing 8MiB codec guard is not demonstrated service capacity. No gameplay-age, distance or renewal limit has been added.

Sixteen focused unit tests, strict production build and Deno wrapper checks pass. SQL fixtures are in `supabase/tests/`; private migrations are versioned in `supabase/migrations/`. The private builder requires an outside-repository session directory for its temporary credentials:

```sh
node scripts/private-slice-build.mjs /absolute/session/private-slice /absolute/session/journey.json
# Deploy only with fresh explicit approval; the generated pinned wrapper has an absolute expiry.
node scripts/private-slice-run.mjs /absolute/session/private-slice
node scripts/private-slice-report.mjs /absolute/session/private-slice
```

Session `private-slice/` retains `calls.jsonl`, `result.json`, `report.json`, fixture/artifact manifests, `transaction-checks.json`, `hosted-log-checks.json` and retirement evidence. These records distinguish measured wire bytes, compute wall time, worker CPU and forecasts.

## Bounded forward-frontier follow-up (local, not released)

A fixed set of seeds 11, 7 and 23 uses the existing legal lookahead fixture with only forward movement and six jump/branch/merge choices. Each run has an 18,000-tick benchmark ceiling, but all terminate from ordinary damage before that ceiling. Every measured interval extends the frontier; no invulnerability, teleportation, edited checkpoints, relaxed physics or additional seed hunting was used.

| Seed | Survived ticks | Frontier, source pixels | Peak checkpoint bytes | Recorded input bytes |
|---|---:|---:|---:|---:|
| 11 | 3,690 | 9,860 | 200,774 | 41,130 |
| 7 | 2,659 | 7,834 | 71,576 | 24,655 |
| 23 | 4,944 | 13,582 | 334,875 | 50,942 |

The largest sampled live checkpoint is 267,820 bytes; the 334,875-byte maximum is terminal. That terminal state retains 530 coins, 427 shots, 798 turret aim samples and 279 branch/chunk visits. These are legally reached workloads, not a demonstration of sustained progress beyond 13,582 pixels or an engine failure at that distance.

All 21 forward chunks match uninterrupted/restored replay exactly. Seven additional continuations reverse through existing history and then attempt to return: two complete both 600-tick directions, while five die naturally during the reverse leg. All nine resulting chunks match the live continuation exactly, including death. Per-interval growth, history counts, largest serialized fields and input bytes are retained in the session evidence.

Local Node restore + atomic apply (including serialization) + an additional encode peaks at 112.0ms. Four selected larger/frontier-backtrack cases produce twelve exact matches in local Deno 2.9.8; its two-restore probe path peaks at 134.7ms. Sampled local Deno heap reaches 49.7 MiB and RSS 154.3 MiB; these include the runtime and embedded probe data and are not hosted-memory measurements. The 1.42x state increase over the prior hosted case does not warrant repeating that probe; **no hosted writes or requests were made in this follow-up**.

The candidate planning envelope keeps 600 ticks, 1,024 commands and 64 KiB per input chunk. Observed maxima are 240 commands and 10,976 bytes. A provisional 512 KiB state allowance is 1.57x the measured maximum, not verified support at that size and not a newly implemented guard. The codec's existing 8 MiB safety limit remains unproven as a service workload. Capacity, retention, admission, actual transactions, redaction and public activation still require their separate reconciliation/acceptance; the benchmark does not require mathematically unlimited storage or introduce a gameplay-duration cap. Gzip sizes are not PostgreSQL TOAST estimates.

Reconciliation with the independent capacity model supports a **narrow private transaction/receipt/cleanup experiment**, not full backend/UI rollout. [Database-to-Edge reads also count toward egress](https://supabase.com/kb/troubleshooting/all-about-supabase-egress-a_Sg_e): the model estimates 15.77-31.32 MB for a hypothetical ten-minute run at the earlier 235,602-byte state, assuming 60 checkpoint reads, metadata/responses, 10% retries and 1x-2x wire expansion. Those are conditional estimates, not measured throughput. The next useful evidence is complete fenced transactions, receipt-only retries, aligned-region latency, wire/metered bytes and cleanup/TOAST reuse, not repeated isolated replay probes.

The ten focused replay tests and strict production build pass; canonical rules identity is unchanged. To reproduce one fixed seed and then measure its existing recording without repeating planning:

```sh
node scripts/replay-benchmark.mjs frontier 18000 /absolute/session/path/frontier.json 23
node scripts/replay-benchmark.mjs recording /absolute/session/path/frontier.json /absolute/session/path/cases
node scripts/replay-probe-build.mjs /absolute/session/path/probe --cases /absolute/session/path/cases/cases.json
```

Session evidence is under `frontier-feasibility/`: `seed-{11,7,23}-{recording,local,measured}.json`, the corresponding `seed-*-samples/cases.json`, `selected-cases.json`, and `deno.json`. The fixture-generation ceiling is a bounded test budget, not a limit on game sessions.

## Ranked replay prerequisite (not released)

**300 unit tests**, the strict production build and **28 focused browser checks** pass. Chromium, Firefox, WebKit and DPR3 touch compare exact canonical Node/browser, rendered/headless and checkpoint-restored state. Checks cover normal keyboard branching, stationary world time during lifts, pause containment, exact menu-entry coin pixels and ground contact; four additional focus cases verify the shared input-reset boundary without pausing gravity. Unit boundaries include blur versus pause, zero-tick control ordering across chunks, active Copilot and grace, flights, merges, rewind, terminal ticks and atomic rejection.

The broader Chromium integration pass had eleven passes, one skip and five failures. An isolated checkout of unchanged `adc8f62` reproduced all four underlying legacy-fixture assumptions: obsolete crawler colors, a physical-pixel edge assertion, branching before the gated entrance settles, and a collapsed tuning section. They are not represented as passing or silently weakened. Existing tutorial choreography, camera entry and consecutive-frame continuity passed.

Legal fixtures use shipped rules and controls only. A 36,000-tick lookahead-controlled journey survives ten simulated minutes with eight forks, seven covered targets, 314 retained shots, 14 simultaneous flights, 32 merges, rewind, Copilot and 282 earned credits. It reaches 10,897 source pixels by roughly two minutes, then stays near that frontier; this is **not** sustained ten-minute forward exploration. Its peak checkpoint is 235,602 bytes. A separate ten-minute opening-area loop performs 300 merges with a 47,406-byte peak. The maximum measured local replay-plus-restore time for full 600-tick chunks was 94.0ms; Node heap measurements include fixture generation and Vite and are not verifier memory measurements.

A bounded authenticated probe in the designated Supabase Free project produced **33 successful exact checkpoint matches**, including cold/warm requests and six concurrent requests. Local Deno 2.9.8 and hosted Edge Runtime 1.79.1 (Deno 2.1.4-compatible) agree with Node. The heaviest recorded case takes at most 204.7ms for restore/replay/re-encoding on the hosted runtime. Sampled heap reaches 27.1 MiB; shutdown logs report up to 31.8 MiB total memory and 1,088-1,287ms accumulated CPU with `EarlyDrop`. These are sampled/shutdown observations, not continuous peak/RSS guarantees. Worker reuse/replacement produced no failed replay requests.

An isolated service-only, one-row storage probe stores the 235,602-byte checkpoint in 89,654 bytes. Eighteen rewrites produce a roughly 1.76MB relation before cleanup: budgeting only the live row misses TOAST churn. RPC wall latency was 224-1,129ms (the sampled Edge workers were in us-west-1; the database is in us-east-1). This is not a measurement of the future lease/receipt/publication transaction path.

The probe's table, RPC and schema were removed. Its function is a JWT-gated 410 tombstone; the operator capability was deleted and no longer authorizes calls. No public leaderboard, production admissions, Pages deployment or replacement itch ZIP was activated. The gateway logged a prefix of custom Bearer credentials; a noncredential `X-Run-Capability` canary was absent from sampled request metadata. Full accepted/error/retry redaction still needs production-service acceptance.

Remaining gate questions include continued forward-history growth, larger verified states, actual production retention/autovacuum/admission budgets and complete service memory/transaction behavior. Do not treat these bounded results as proof of unlimited Free hosting or impose an unapproved gameplay-duration cap.

Reproduction:

```sh
npm test
npm run build
npx playwright test tests/replay.spec.ts tests/coin-entry.spec.ts tests/coin-ground.spec.ts tests/focus.spec.ts
node scripts/replay-benchmark.mjs
node scripts/replay-benchmark.mjs journey 36000 /absolute/session/path/journey.json
node scripts/replay-probe-build.mjs /absolute/session/path/probe /absolute/session/path/journey.json
# In Node or Deno: import probe.mjs, then await run(0), run(1), run(2), run(3).
```

The probe builder creates a fixed, self-contained shared-code bundle and expected checkpoint hashes; it does not deploy anything. Hosted execution requires a separately approved, expiring, authenticated diagnostic envelope. Session evidence includes `replay-final-{units,build,browser}.log`, `replay-existing-fixture-failures.json`, `replay-journey-growth.json`, `replay-deno*.json`, `replay-probe/warm-concurrent.json`, `replay-probe-heavy/hosted.json` and `replay-probe-cleanup.json`.

## Native coin replacement, continuity and Copilot protection

The supplied `coin_02.png` (five 10x12 frames) and `coin_static_02.png` are byte-identical to their originals. The old drop reproduced 30 opaque pixels penetrating flat ground by three native rows. GPU edge checks now find contact with zero penetration in all five poses on flat/ramped terrain, multiple branch depths and fractional camera scales. Actual desktop/portrait tutorial conversion and collection preserve the three-credit arrival reward.

Start previously regenerated the preview seed, changing coin positions and bob/rotation phases. Keyboard, pointer and touch entry now preserve exact rendered coin poses and framebuffer-region hashes through the transition and settled gameplay, including reduced effects. Copilot placement previously deliberately reused a coin center; multi-seed/neighbor-chunk and copied-branch checks now reserve native footprints and hover envelopes without removing coins.

Renderer-event evidence verifies one actual white presentation frame, followed by restored authored colors and phase-continuous forward-time flight rotation while world time is stationary. The flash ends even during a pause; reduced effects retains frame zero and the in-place fade. HUD art remains static. The authoritative damage guard now blocks the reproduced powered-projectile death, including acquisition contacts and the full 15 fixed steps of post-visual immunity; the next step can damage again. Visual and offensive durations remain five seconds.

All **290 unit tests** and strict TypeScript pass. The combined browser run passed 86 cases across Chromium, Firefox, WebKit and DPR3 touch; six failures exposed two obsolete fixtures (the now-one-frame flash and a walking seed whose safe pickup moved). Both corrected fixtures pass focused Chromium reruns. Session logs retain the original failures and reruns rather than treating the broad run as entirely passing. `coin-two-evidence/`, `coin-two-browser/`, `coin-feedback-final/` and `coin-two-before/` contain native frames, contact measurements, entry histories and desktop/portrait evidence. This revision supersedes the older static-flight, artwork-size and projectile-vulnerability descriptions below.

## Authored AI Credit animation and static icons

The original five-frame strip and static icon are preserved byte-for-byte. All five 12x16 world poses retain exact RGBA, centered registration and native texel pitch through palette composition, zoom and culling/re-entry. Path and dropped credits share signed environmental animation; idle/pause hold it, rewind retraces it, and reduced effects holds frame zero. The HUD and flights use the static 12x16 artwork at native UI size. The HUD number, collision/physics radii, collection lineage and arrival scoring are unchanged. This supersedes the older procedural coin-shine validation below.

All **280 unit tests** and **44 focused browser cases** pass across Chromium, Firefox, WebKit and DPR3 touch. Coverage includes native source pixels, absent additional shimmer, world/HUD/flight color correction, explicit missing/malformed-art errors, real tutorial rewards, pause/reset, lineage and separately timed contact/arrival audio. Historical browser fixtures now use the eight-step tutorial, wait for the settled entrance, isolate music from SFX recording and account for presentation sampling after a flight's launch. Session `coin-art-evidence/` contains the rendered five-frame/static-icon review, desktop/portrait gameplay and merge/collection captures, and real three-credit reward records; `coin-art-final.log` records the clean focused run.

## Focus loss without automatic pause

Blur clears every keyboard, pointer/touch and button-key owner plus pending edges and merge hold, but leaves gameplay/tutorial mode active. Startup/entry interruption settles safely without stealing focus. Hidden tabs receive zero simulation delta; visibility/focus/page-cache return discards the first elapsed frame. Explicit Pause/Escape, manual-pause persistence, viewport safety and settings remain intact.

The strict build and 16 focused browser checks pass across Chromium, Firefox, WebKit and DPR3 touch. Actual headed Chromium tabs were also driven through isolated raw-CDP contexts, avoiding Playwright's always-focused emulation: real blur/focus and hidden/visible events, held native keyboard/touch controls, 600ms background holds, unchanged environmental/action clocks while hidden, first-frame return without catch-up, persistent manual pause, and automatic tutorial continuation all pass. No application visibility properties or events were synthesized for this evidence. See session `focus-native-evidence.json`, `focus-native.log`, `focus-browser.log` and `focus-build.log`. Earlier Playwright-native-tab attempts never actually hid the emulated page and are not validation evidence.

## Nine-step tutorial, hierarchy and framing

The final retained original lessons are 1/3/4/6/8/11/12/15/17. All nine run continuously, replay from exact incoming states, stage only the patrol, merge it into three physical rewards, collect all three, and retain full health. Both original enemies are visible and included in real branch coverage after the gated 64-world-pixel rightward entry pan. Normal camera defaults and saved settings are unchanged.

Titles use bitmap scale .75 (down from 1); descriptions use 1.5 (up from 1), with an exact 1:2 ratio, shared X128 leading edge and at most two wrapped lines ending above Y76. Arrows and parentheses have real bitmap glyphs. The redundant bottom hint is removed; native buttons and accessible shortcut help remain. Numbered path labels now read BRANCH 1, BRANCH 2, etc.; MAIN and numbering are unchanged. Tutorial keycaps sit above the first branch label rather than covering it.

Eight focused unit tests and the strict build pass. The desktop/touch browser run has 17 passes and one profile-specific skip; its two boundary-image failures were three/seven pixels of the new second caption line at output row 78. After extending the caption-only exclusion through row 79, six confirmation cases pass, including exact world pixels/state across every boundary and four replays, full nine-step flow and entry/resize/exit camera behavior. Session evidence: `tutorial-{before,after}-evidence.json`, `tutorial-{before,after}-{desktop,touch,portrait}-*.png`, `tutorial-browser.log`, `tutorial-confirmation.log`, `tutorial-build.log`. All 27 final viewport/lesson captures retain three health; typography scans before/after are empty. No public deployment.

## Branch-assisted jump timing

The unchanged lift curve now contributes a one-shot, progress-weighted jump bonus, bounded to one local branch rise of extra full-held height. Default measurements, with world apex relative to the main platform:

| Takeoff | Initial velocity (px/s) | World apex (px) | Ballistic rise above support (px) |
|---|---:|---:|---:|
| Ordinary | 275.97 | 55.99 | 55.99 |
| Simultaneous branch/jump | 292.46 | 120.89 | 62.89 |
| Early, 0.067s into lift | 343.08 | 144.54 | 86.54 |
| Mid, 0.167s | 382.23 | 165.42 | 107.42 |
| Late, 0.300s | 393.71 | 171.97 | 113.97 |

Tap/hold measurements also cover 0.8s linear and 0.2s power-5 lifts. Later launch is strictly stronger, all cases land safely, and stationary branching/jumping leaves environmental time at zero. Tests verify exactly-once support transport, no repeated/third-jump bonus, one-rise energy bounds, no merge/parent-path bonus, pause/clone equality, release energy and continuous lift completion.

All **269 unit tests** and the strict build pass. Focused native keyboard/DPR3 multi-touch checks cover ordinary double-jump limits, combined/later takeoff and landing; full tutorial/replay checks remain intact. Default-tuning native captures measured simultaneous world apex 120.89px and later apex 170.72px desktop / 171.95px touch, with no simulation injection. The browser regression uses an explicit 0.8s lift to leave a reliable native-input timing window under tracing; exact default/nondefault timing is measured in fixed-step tests.

## Explicit intro-menu selection

The intro now starts only through fresh Enter/Space or button click/tap. All four arrows cycle visible focus between Enter the graph and Tutorial; unrelated typing/gameplay keys do not start either mode. The primary action receives initial focus, while native Tab, focused Tune controls, modifier shortcuts and browser navigation remain intact. Both entry paths consume held activation/movement keys through settlement; returning from a run restores the primary choice and early tutorial exit restores Tutorial.

**34 focused browser cases** pass across Chromium, Firefox, WebKit and DPR3 touch, including native click/tap entry, loading, repeats, modifier-release ordering, tutorial exit/re-entry and editing controls. Strict TypeScript/production build passes. Captured desktop/touch primary and tutorial-focus views retain the existing pixel font, CRT aperture and readable replacement hint.

## Combined release-candidate integration

The combined revision passes **28 desktop/DPR3-touch integration cases**, all **264 units**, and strict production packaging. The integrated pass includes the warmed actual startup, native splash entries, coin-count rendering, saved tuning, keyboard/menu recovery, complete tutorial curriculum and byte-identical lesson/replay boundaries, floating Copilot frames, powered feedback, opaque coin shine and authored walker timing. An old tutorial assertion is now based on actual visible fork targets: the requested 1.25 opening zoom excludes its distant shooter while retaining the lesson's walker. Keyboard checks wait for the intentionally gated entrance, and transition sampling starts with activation rather than expiring during browser actionability waits. No gameplay changes were needed for those test assumptions.

## Coin-count arrival pop

The numeric count alone jumps to 1.20 at authoritative HUD credit and returns to 1.00 with a cubic ease-out over exactly 250ms of action time. New arrivals restart the same bounded pulse; contact/launch, saved scores and reset do not trigger it. Its left/bottom anchor is fixed, including 9-to-10, and reduced effects retain the existing arrival feedback without scale travel. Rendering does not mutate reward/timer state.

All **264 units**, the strict build and **12 targeted browser cases across four profiles** pass. Checks cover exact endpoints/easing, retrigger, no launch pulse, pause, cloned tutorial state, reset, stationary surrounding labels and native-pixel rendering at 1x/3x. Actual default-CRT keyboard/touch pickup-to-credit recordings and traces in session `coin-pop/` confirm no growth at contact, bounded growth on arrival and full settling; `numeric-review.png` shows isolated 9/10 peak and settled frames.

## Cold first-load startup cadence correction

A release review correctly identified skipped early reveal frames. Lightweight uncaptured first loads confirmed that the first GPU submission completed asynchronously: the next animation frame advanced directly to 697ms desktop / 725ms touch-emulated. A postrender `gl.finish()` alone did not synchronize Chromium's work. The correction keeps the loading canvas hidden and performs one four-byte pixel readback after the first real filtered render, then consumes/starts the presentation clock and reveals that prepared frame. There is no per-frame readback, clock clamping or flash held through compilation.

Uncaptured corrected loads advance first to 2.5ms / 3.4ms and observe every temporary resolution level 2-14 plus early 200-400ms reveal frames. Sixteen four-profile cadence/lifecycle cases and the strict build pass. Refreshed actual first-load recordings and lightweight traces are in session `startup-cadence/final-{desktop,touch}.mp4` and `.json`; `before-*` and `readback-*` preserve the uncaptured comparison. These supersede the earlier startup footage as timing evidence.

## Splash exit and HUD entrance

The title, tagline, best score and native buttons leave left over 220ms; the life/coin/high-score strip enters from above at 60-300ms. Three timing units, eight four-profile entry/lifecycle cases, four existing tutorial-keyboard cases and four startup-reentry cases pass, as does the strict build. Input, damage, action/environment clocks and tutorial progression wait for the settled frame; repeated activation cannot restart entry. Reduced motion skips travel, focus loss settles into pause, and portrait resize/menu return/replay preserve accessible controls.

Actual silent keyboard/touch recordings and traces in session `splash-transition/` show both destinations, including a physically held starting Space key without a buffered jump. The rendered sequence review confirms real shared displacement and stationary world branch labels; `desktop.mp4`, `touch.mp4` and `*-sequence.png` are the review media.

## Live CRT cabinet and once-per-page startup

The supplied v5 `(2)` CRT section is applied independently of the already-updated camera section. The curved rounded aperture no longer extends clamped border texels. Its neutral dark bevel receives localized current-render reflections through one at-most-320x180 downsample and four dense low-resolution blur passes; there is no framebuffer feedback or steady gameplay quantization. Screen bloom remains disabled.

The strict build and **259 units** pass. **37 targeted browser cases pass across Chromium, Firefox, WebKit and DPR3 touch**, with three unsupported budget exercises intentionally skipped. Controlled red/right, cyan/left and gold/bottom sources affect their corresponding bevel; removing them restores the exact dark baseline and outer corners remain opaque black. Frozen real-game captures also match byte-for-byte. Existing per-control extremes, fresh/reset/export/import, exact master-off restoration, reduced effects and GPU-budget recovery pass. A temporal jumper fixture now stays in the opening safe area rather than accidentally collecting a camera-dependent Copilot spawn.

Startup uses the source-backed concurrent 200-800ms reveal, 200-1200ms stepped brightness, 400-1800ms resolution and 1000ms/300ms flash tracks. Focus interruption, reduced motion, reload, menu/run/tutorial reentry and held-key gating are covered. Actual silent desktop/touch MP4s record first load and gameplay, with no simulation movement during boot. The initial review caught sparse-blur banding and a clipped portrait pause panel; the final dense kernel and letterbox-expanding native dialog correct both. A smoothed-frame-clock timeout led to using monotonic presentation time rather than simulation-style delta clamping.

Session `crt-monitor/` contains before/after images, final responsive screenshots, controlled-source and startup-phase images, actual MP4s and traces, test/build logs, and timing samples. In isolated 180-interval fixed-source runs after warmup, monitor-on means were 21.94ms desktop and 21.11ms touch-emulated versus about 16.67ms off; both on-path p95 values were 33.4ms. These are bounded host observations, not a 60fps or physical-phone guarantee. Native world rendering is not downsampled to hide that cost.

## Supplied camera defaults

Only the camera section of the supplied v5 `(4)` preset is imported: start/minimum zoom 1.25/0.7, depth factor .47, deadzone .13, look-ahead .35 and look/follow/vertical/zoom damping 2.5/7.5/7/5. A new camera rig uses the same authoritative starting zoom as reset; its previously hardcoded .88 is removed. No camera algorithm or noncamera preset section changes.

The strict build, **35 camera/tuning/collectible units** and **four fresh/export/import/reset browser profiles** pass. An isolated clean context also verifies the exact camera-only source diff, a custom live camera import followed by explicit Reset/export, and byte-identical saved audio/accessibility/best-score preferences throughout. Session evidence is `camera-defaults/evidence.json`; the user's browser/settings were not modified.

## Native opaque white coin shine

The strict build, **45 coin/lineage/contact units** and **12 four-profile native coin/walker/jumper cases** pass. GPU checks isolate CRT and verify exact `[255,255,255,255]` after palette composition, zero mask alpha outside the silhouette, two-pixel diagonal rows, all five discrete poses, no edge-on band, negative-time/re-entry phase, common physical pitch at 1x/0.6x/1.25x and unchanged drop width. The old `.65` glint still changes its separate pixels, while reduced effects suppress the new travel. Converted-enemy checks use actual body draws rather than assuming the shared authored mask contains no surviving coins.

Actual default-tuning keyboard/touch captures cover forward motion, held environmental time, reverse/replay, explicit pause and arrival credit. Their trace checks distinguish genuinely paused frames from resume frames when checking the action clock. Final evidence is `coin-shine/`: desktop/touch MP4s, screenshots and traces, six native patches plus the labeled nearest-enlarged `native-strip.png`, and test/build logs. Pure white is verified before optional CRT optical/scanline modulation; gameplay mechanics and saved settings are unchanged.

## Copilot contact destruction instead of invincibility

The strict build and **162 focused units across 14 suites** pass. Twenty-two new cases cover every enemy type, retracted gates, airborne-origin drops, ordinary hit protection, hidden switches/fork departure, swept pickup/expiry/refresh gaps, exactly three physical drops and later arrival credit, separate-copy lineage, snapshot/rewind and merge-only graph marks. Source firing is clipped at the actual kill fraction: a shot born earlier in that same step survives, while a coincident or later scheduled shot never fires. Retiring a destroyed branch copy now clears only its active-depth lookup; a fresh fork of an untouched parent remains eligible, without re-awarding the retired identity.

Four browser/audio profiles verify the short impact/coin-tail schedule and existing mute, pause, reset and node cleanup. Actual default-tuning keyboard footage acquires Copilot, breaks a walker and turret, then reverses/replays without new conversion awards. The focused touch-DPR3 footage walks into a walker and follows all three resulting coin IDs through HUD arrival. Contact drops retain their initial physical pop before magnet attraction; projectile damage remains visible in both runs. Final MP4s, screenshots, read-only traces, scripts and logs are in `copilot-contact/`. This supersedes the older body/projectile-immunity expectations below; no deployment or saved-user-setting change was made.

## Box-free Copilot head at character mid-height

The pickup has no rectangular backing or border. Only Copilot placement changes from Y30 to Y14; hearts stay at Y30. Its original 18x12 pixels and 700ms/100ms loop remain unchanged, with the shared stepped hover/contact center ranging from Y12 to Y16 independently of player jumps/branches.

The strict build, **26 collectible/tutorial units** and **eight four-profile native rendering/error cases** pass. Every hover bin compares the rendered image with an otherwise identical empty scene: no pixels outside the authored alpha change, including the former backing/border area. Actual desktop/touch walking captures, reversal/idle and collection still measure exactly five action seconds. Final pickup appearance evidence is now `copilot-floating/` (MP4s, screenshots, traces and logs); the older boxed `copilot-review/` images are superseded.

## Stronger jumper wind-up

The horizontal prejump coefficient is now four native world pixels instead of two. Frequency, sine envelope, anticipation duration, 33ms/200ms frames, flight cadence, height and travel are unchanged. Shared clearance and nearby-query bounds include the larger excursion; rendering and contact still use the same signed-time pose.

Session `jumper-jiggle/` records the strict build, **43 focused units** and **four cross-profile frame-aware culling cases**. The new regression checks the enlarged peak, unchanged endpoints/frame two, outer-envelope discovery and actual collision. Real desktop/touch wind-up previews plus forward/freeze/reverse clips are saved with pose traces: sampled peak-to-peak excursions are 7.05px and 6.06px respectively (finite rendered-frame sampling, not theoretical maxima). No unrelated defaults or deployment changed.

## Walker 02 artwork

The supplied 104x26 PNG is preserved byte-for-byte. Its four frame bounds and transparent bottom row remain unchanged; 102 RGBA texels change, including one newly opaque texel in frame two. New cool accents retain their authored colors. Fixed `(13,25)` registration, existing staged mappings, no-flip facing and signed 100ms frame timing are unchanged.

Session `walker-02/` saves the strict build, **six timing/merge-record units**, **12 four-profile native-frame/palette/staging/culling/error cases**, real desktop/native-touch MP4s and read-only frame/pose traces. Both gameplay runs show all four frames, frozen jumping, reversal, staged copies and merge conversion. No collision, patrol, settings or deployment changes.

## Jumper 03 artwork

The replacement PNG is byte-identical to `Jumper_03.png`. All eight 26x36 alpha masks and opaque bounds match the prior sheet; 100 colored pixels change, adding blue/lavender accents and deeper dark details. The compatible original atlas, fixed `(13,36)` origin, staged accent mapping and 33ms/200ms timeline remain unchanged.

Session `jumper-03/` contains the passing strict build, **19 focused timing/tutorial units**, **12 four-profile native-frame/palette/staging/culling/error cases**, real desktop/touch gameplay MP4s and signed-time traces. Controlled native frame samples accompany the clips. Movement, height, travel, cadence and defaults are unchanged; no deployment.

## Authored Copilot pickup and stepped hover

The supplied 144x12 PNG and eight-frame atlas are byte-identical to their attachments. The strict build, **38 focused units** and **20 four-profile browser cases** pass. Checks cover every 700ms/100ms boundary, signed wrap, held integer hover, reversal, idle/pause, culling, clone replay, exact authored RGBA/alpha, native/physical pitch and explicit malformed/missing artwork errors. Contact regressions prove both the hovered center and the previous center at a crossed 100ms boundary are used; five-second duration, hearts, powered rendering and tutorial replay remain intact.

Session `copilot-review/` saves the logs and silent 30fps desktop/native-touch actual gameplay MP4s, screenshots and read-only pose/claim/countdown traces. Both runs stage/merge the opening enemies, approach the real seeded pickup, hold idle, reverse/replay and physically collect it. Each observed buff lasts five action seconds before expiry. The bounded visual review required no correction. No defaults, active browser state or public deployment changed.

## Continuous graph paths and permanent merge records

The strict build, **44 focused units** and **28 four-profile browser cases** pass. Checks cover captured moving-target X, once-only/no-kill/staging behavior, nested receiving identities, retired versus new forks, chunk eviction, reverse time, clone/tutorial replay and unchanged support/rewards. Native/physical pixel checks cover teal-white-teal active spans, purple inactive paths, filled fork centers, removal of periodic noise, actual conversion notches, collapsing supports and early/mid/late nested connectors. Existing world-star sampling, turret tracking and jumper timing remain covered.

Session `graph-review/` contains `unit.log`, `build.log`, `final-browser.log` and silent 30fps desktop/native-touch before/after MP4s with screenshots and read-only event traces. Actual staged merges capture X=243.3904 (desktop) and X=240.8609 (touch), not the encounter's nominal X=232; every subsequent captured frame retains that X through backtracking. The pixel fixture disables transient fork particles so they are not mistaken for path overpainting. Earlier logs include that fixture correction and obsolete two-row connector expectations; the final matrix is green. The bounded desktop/touch review required no further visual changes. Defaults, active browser state and deployment are unchanged.

## Extended 0.75-second turret charge

Both authored base/barrel fading and the smooth predictive aim blend now use a full 0.75 environmental-second window. Only too-fast nominal firing periods are floored to `0.75 / 0.76` (about 0.986842s), preserving seeded 12% jitter while guaranteeing at least 0.75s between consecutive events. Slower schedules, phase, speed/lifetime and the Copilot pickup are unchanged.

Session `turret-charge/` contains the passing strict build, **52 focused units** and **28 four-profile browser cases** covering exact start/mid/end/reset boundaries, fast/default/slow branch schedules, preserved slow birth snapshots, actual fast emission enumeration, bounded on-axis tracking, cached-ray replay, projectile lineage and tutorial boundaries. Final-art desktop/touch gameplay videos and step traces show a complete next-shot sweep from zero to over 0.997 charge before firing, then immediate reset. Defaults and the user's browser state were unchanged; no deployment.

## Authored jumper with revised 33ms action frames

The PNG and atlas match the supplied files byte-for-byte. The signed-time sequence uses 33ms, not 100ms, for frames 3/4/5 and 6/7/8; frame 5 extends to the actual apex and the second frame-7 hold remains 200ms. Original flight/cadence, 60px height, 32px travel, anticipation and 0.16s landing rest are unchanged. The shortest 0.45s flight still leaves 86ms of idle after the final hold.

Session `jumper-review/` saves the strict build, **66 passing focused units** (`unit-33ms.log`) and **28 passing four-profile browser cases** (`browser-33ms.log`): all eight frames, both facings, full 36-row registration, native/physical sampling, activated copies/opacity/conversion, current-frame viewport eligibility, explicit missing/malformed assets, walker/turret preservation and tutorial pixel/state replay. Units include short/long flights, exact boundaries, negative wrap, freeze/reversal/pause, cloned state and the existing lower-jump/upper-switch collision threat.

`desktop.mp4`/`touch.mp4` show actual seeded gameplay, forward/frozen/reverse/replay motion and branch copies with unchanged defaults. The separately labeled `frame-timing-comparison.png` is a controlled renderer comparison, not gameplay: all 18 short/long-cycle GPU patches exactly match the source RGBA, including transparent pixels. No visual correction was needed.

A broader legacy browser selection also found five failing scenarios (20 cross-profile failures); all five reproduce on the isolated pre-jumper `9bba402` baseline. They concern obsolete crawler colors, a viewport-edge assertion, old initial shooter visibility expectations, a crawler route losing health and a scripted jumper route exhausting its lives before merge. Those unrelated expectations/mechanics were not changed. `browser.log` and `baseline-browser.log` retain that evidence; they are not passing-suite claims. The earlier 100ms checks are superseded by the explicitly named 33ms logs/media above.

## Updated shooter sheet

`shooter_02.png` is stored byte-for-byte; all four 26x26 frame alpha masks match the prior sheet. The measured 17x7 barrel, pivot, 13px reach and rim colors are unchanged. The new base has cool blue accents and a darker neutral core; the procedural neutral bore now uses the supplied `#2c1551` rather than the old rim-shadow purple.

The strict build and all **20 turret browser cases** pass across four profiles, including native neutral/charged composition against the current frame pairs, intermediate fades, world-up rims/zoom/DPR, staged alpha, viewport eligibility and explicit asset/shader failures. Session `shooter-02/` saves the logs and final desktop/native-touch actual-gameplay MP4s, screenshots and read-only tracking traces. These use the completed smooth controller, not a static renderer mock. No defaults or deployment changed.

## Continuous turret tracking through branches and merges

The defect was reproduced on `2039826` before changing the controller: all three initial regressions failed. In both real-control captures, all 123 frozen-environment support-moving steps left the aim unchanged. The old touch trace also showed a 39.08-degree firing-step snap. The cause was environmental-time samples overriding live support geometry, an aim target updated only when that timestamp changed, and a separate birth-time prediction overwriting the barrel angle.

The replacement uses simulation-owned shortest-arc tracking, a 720-degree/second turn bound, smooth precharge blending and exact fractional-birth integration. Branch/merge geometry and final catch-up can turn the barrel while environmental time is held; ordinary idle/jump freeze and explicit pause remain intact. Fresh shots leave the actual 13px tip along the bounded angle. Cached rays are preserved when reachable; a genuinely geometry-diverged rebirth with insufficient turn time keeps its ID/speed/cadence but uses the current barrel ray. Already-airborne rays never move. Boundary markers prevent duplicate emission at an already-fired timestamp.

Session `turret-tracking/` contains the failing `baseline-unit.log`, passing production `build.log`, **81 passing focused unit checks** in `unit.log`, and **32 passing browser cases** in `browser.log` across Chromium/Firefox/WebKit/DPR3 touch. Regressions cover stale branch/merge tracking, airborne prediction, both sides, shortest arcs, moving nested transitions, exact/near birth, changed-geometry retargeting and deterministic replay, restoration after local aim eviction, event uniqueness, unchanged airborne rays, source lifetime, approved native turret/walker appearance and exact tutorial boundary/replay continuity.

`before/` and `after/` contain silent H.264/30fps desktop and native-touch gameplay videos, screenshots and fixed-step angle/target/pivot/muzzle/shot traces. `metrics.json` records zero rotation-bound violations, zero unchanged-aim support-moving steps (out of 123 per after capture) and zero mutated airborne rays. Maximum after turns were 11.76 degrees desktop and 9.66 degrees touch. The first after-touch capture held Merge long enough under concurrent browser-test load to trigger the existing multi-merge behavior; the saved confirmation uses an ordinary down/up tap and completes the same scenario. This was a capture correction, not a game change. No artwork, defaults, user-browser settings or Pages deployment changed.

## Authored walker

The supplied 104x26 sheet is stored byte-for-byte. Four 26x26 frames play in authored order at 100ms per frame on signed environmental time, independently of patrol period/speed. The native GPU output matches all four supplied frames and all four cyan/white staged variants with **zero differing RGBA pixels**. The grounded (13,25) origin accounts for the transparent last row without changing collisions or movement.

Session `walker-review/build.log`, `unit.log` and `browser.log` record a successful strict production build, **47 focused unit checks**, and **32 passing browser cases** across Chromium, Firefox, WebKit and DPR3 touch. Coverage includes exact/near-boundary/negative timing, fixed-step reversal, jump/idle/pause stability, authored colors and alpha, native and physical sampling, two living staged copies, top-switch eligibility, merge removal, explicit artwork-load failure, all four frames at viewport edges, existing turret appearance, world pixels/stars and exact tutorial boundary/replay continuity. The physical checks retain the existing 1/16-texel GPU edge-tie envelope; native comparisons remain exact. No unrelated pre-existing browser cases are counted in this selection.

`desktop.mp4` (1280x800, 9.40s) and `touch.mp4` (844x390, 13.87s) are silent H.264/30fps **actual keyboard/native-touch gameplay**. They show the walker moving forward/reverse, remaining frozen during a player jump, staging, nested copies and merge conversion. Read-only frame traces in `desktop.json`/`touch.json` confirm each displayed frame, native scale and unchanged full v5 defaults. `reference-contact-sheet.png` is explicitly a controlled-renderer comparison; `reference-comparison.json` records its eight exact matches. One batched desktop/touch visual review needed no rendering correction. No user-browser/settings changes or public deployment were made.

## Authored turret and procedural cannon

The supplied sheet/atlas are stored byte-for-byte. The actual neutral-left shader output matches the supplied finished reference in all 26x26 RGBA pixels (zero differences). The barrel sits behind the base/head, pivots at (13,13), has the measured 17x7 beveled silhouette and emits from a 13-world-pixel tip. Eight cardinal/diagonal orientations retain the fixed base, one-native-pixel world-up rims and unchanged native samples through zoom and physical scale. Final display checks use the existing 1/16-texel GPU edge-tie envelope; native/reference comparisons have no such exclusion.

The exact jittered firing schedule drives the 0.25-second fade and reset, including negative time and independent branch schedules. Focused simulation checks cover stationary jumping/freeze, reverse aim traces, read-only rendering, finite local history, axial-offset interception, left/right/airborne/upper targets, fractional transition origins, cached re-emission and converted/removed sources. At unusually high live firing rates, the next shot interrupts the fixed-duration fade rather than changing firing cadence. A renderer regression caught flight being hidden behind another copy's new head; projectiles now compose above hazard bodies without changing their trajectories or collision rules.

Evidence in session `turret-review/`: `build.log` and **47 focused unit checks** in `unit.log` pass. The selected four-profile browser matrix in `browser.log` has **64 passes and four failures from the new test incorrectly expecting rounded rather than Phaser's truncated 8-bit opacity**. After correcting that expectation, `confirmation.log` has **eight passes**: those four opacity cases plus four exact tutorial-boundary/replay cases. Thus every selected case has passing evidence; this is not presented as a single clean 72-case run. Shader/base registration, continuous charge colors through the common palette pass, active/inactive silhouettes, shooter-only edge visibility, asset/shader failure UX, all projectile cases, all character lighting cases and existing native render cases pass.

Four older `fork-coverage.spec.ts` cases also fail unchanged on accepted revision `e2dbd9cbd53a284bb923937e461196881b14ad81` (`baseline-browser.log`): obsolete gold switch expectations, a no-hit assumption contradicted by existing predictive shots, a pre-existing non-shooter minimum-zoom visibility discrepancy, and an opening shooter assumed offscreen despite the current opening layout. They were not changed or counted as passing. The new shooter-specific viewport test retains exact coverage-versus-visible-pixel assertions.

`desktop.mp4` (1280x800, 14.13s) and `touch.mp4` (844x390, 14.93s) are silent H.264/30fps **actual keyboard/native-touch gameplay**, showing freeze during a jump, aiming on both sides, charge/emission, rewind and nested branches. Each capture records three actual births with 13px on-axis launch positions and unchanged shot speed; full v5 defaults and unit sprite scales remain unchanged. `desktop.json`/`touch.json` retain the traces. `neutral-left-comparison.png` and `reference-contact-sheet.png` are explicitly labeled controlled-renderer comparisons, not gameplay. The first touch recording stopped because the capture harness ended its held movement finger along with jump; the corrected gesture sequence is the saved final recording. No public deployment or user-browser/settings changes were made.

## GameSet ground lighting and final character composition

The supplied base, lighting mask and named-frame atlas are stored byte-for-byte, preserving all 19 frames, animation timing, silhouette and native texel pitch. The actual off-white mask is clipped to base alpha. A character material inside the existing Phaser 4 world filter uses feet-to-active-surface distance, including forks, ramps and merges; it does not add a rescaled overlay, CPU recoloring or another full-scene pass.

The initial rendered check reproduced the reported vertical misalignment: a character at native Y161-188 had light at Y402-410. The shader had mixed top-origin sprite/atlas coordinates with bottom-origin framebuffer and image-sampler UVs, including sampling the wrong atlas row. Both V-coordinate boundaries are now converted explicitly. No sprite flip, scale or origin change was needed. Final checks cover every frame in both facings, unmasked RGB, alpha, camera pan/zoom and final physical display samples.

The user's final composition direction supersedes the earlier state-precedence implementation: lighting now blends over the existing normal, hit-white/red, low-health red/normal and Copilot purple/teal/white appearance. Feedback retains its prior tint/palette treatment before the shared final masked blend. Zero illumination retains each underlying appearance exactly; no untinted base RGB replaces feedback colors. Near/mid/far samples at 0/39/78 world pixels retain distinct powered colors and both low-health phases. Invisibility, pause, healing and reduced-effects behavior remain intact.

The entire supplied v5 preset matches shipped defaults, fresh state, actual import, reset and exported documents in isolated desktop/touch contexts. Only three of its values differed from the in-progress defaults: Max brightness 0.57, Falloff distance 78 and Falloff power 1.05; Min remains 0. All other supplied values, including the jump-trail and 60-pixel jumper settings, are unchanged. Strict v1-v4 migration preserves existing values and supplies the new lighting section. Missing/mismatched artwork and a deliberately corrupted real shader reach the explicit error UI.

Final evidence in session `character-lighting-review/`: **40 focused unit tests**, **40 selected browser cases** across Chromium, Firefox, WebKit and DPR3 touch, **four exact tutorial-boundary cases**, and the strict TypeScript/Vite build pass (`final-unit.log`, `final-browser.log`, `final-tutorial.log`, `final-build.log`). The earlier `first-browser.log` alignment failures and the earlier 48-case browser run predate the final composition request; the final logs are authoritative for this revision.

Real keyboard/native-touch captures show walking, jumping, nested forks, a ramp, merge and live slider edits. Main and Fork 1 both reach 0.57 light strength at zero clearance despite different zoom; 50.897 world-pixel jump clearance gives 0.187862 on both. Every captured sprite scale remains 1, and neither context reports a runtime error. `desktop.json` and `touch.json` retain the traces and complete-preset checks; their matching exports retain the supplied document. Readable nearest-neighbor matched near/far crops and `character-states.png` show actual final-filtered texels, not repainted artwork.

Silent H.264 MP4s are 30 fps: `desktop.mp4` is 1280x800/14.77 seconds and `touch.mp4` is 844x390/23.27 seconds. The separately labeled `character-states.mp4` is a 1280x800/19-second controlled-renderer comparison of powered/low-health appearance and clearance, not a real-input run. The bounded visual pass found no remaining mask-registration defect; separate scrolled desktop/touch control details keep the four sliders readable. Automated audio stayed isolated, the user's active tuning browser was not manipulated, and no deployment or ZIP was changed.

An additional four-profile confirmation in `final-visibility.log` retains the explicit maximum-brightness invulnerability case: when the character is hidden, the light is hidden too and the filtered pixels are unchanged.

## Higher jumper threat

The shipped jumper height is now 60 world pixels; player jump height, 58-pixel lanes, jumper distance/timing and imported jump-trail defaults are unchanged. At the same upper-switch contact, the former 40-pixel arc leaves health at three while the default 60-pixel arc stages the switch and removes one heart. Those two new threat/expiry regressions failed under the old default and pass after the change. Existing cross-branch collision already handles the taller leap; no immunity, inactive-copy or departure-protection logic needed changing.

All 42 focused jumper, fork-departure, collectible and tuning tests pass, as does the strict build. Coverage retains reverse/frozen motion, harmless switch/converted copies and protected staging followed by immediate vulnerability at Copilot expiry. The continuity bound now derives from the configured arc's maximum vertical speed instead of assuming the old height. All four browser profiles pass the existing jumper atomic-apply/export/reset/migration case. Evidence is in session `jumper-height-review/unit.log`, `jumper-height-review/build.log` and `jumper-defaults-browser.log`; no active browser preferences were changed.

## Copilot boost, healing hearts and powered switches

195 unit tests and the strict production build pass. Placement checks cover 100 seeds at three opening zoom widths across 12 adjacent cells, including chunk seams, random variable spacing, clearance, culling/regeneration, live-tuning stability, health changes and irreversible identities. Both pickup types retain their separate two-screen quotas. Hearts add exactly one up to three, do not consume at full health or attract under Copilot, and never award coins/protection.

Focused simulations cover exact 2x displacement and signed time in either direction, five unpaused action seconds, refresh without stacking, idle/pause, unchanged jumps/lifts, blocked movement, body/projectile immunity and exact expiry. Magnet checks exercise remote and cross-branch materialized coins, new chunks, complete merges, swept contact, pending HUD flights and exactly-once arrival credit. Expiring attraction preserves position and returns survivors safely to ordinary drops.

Switch immunity was already confined to damage; the remaining interaction weakness was endpoint-only contact. One shared swept switch path now covers powered crossings from either direction with both endpoints outside the contact box at legal maximum tuning/fixed-step values. Regression cases retain once-only staging/feedback, lineage and merge conversion while simultaneous ordinary bodies/projectiles remain harmless; uncovered targets stay ineligible.

All 36 selected audiovisual/HUD cases pass across Chromium, Firefox, WebKit and DPR3 touch. `collectible-review/final-browser.log` retains a 34-pass/2-timing-failure run; `menu-rerun.log` contains all four passing final confirmations after short-lived boost observations and pause clicks were made in the same browser frame. Actual rendered pixels verify all three powered colors, low-health precedence/resumption, frozen pause state, steady reduced mode, timer drainage and immediate last-heart warning removal after healing. Real menus cover first music opt-in during a boost, mute, active-boost Main menu exit, Tutorial and fresh-run cleanup.

Both cached music arrangements retain the recognizable opening lead at its original pitch and use native playbackRate 1: 32 bars at 112/224 BPM, 3,291,429/1,645,714 stereo frames at 48kHz. Their measured peaks are 0.06227/0.07839, and seam jumps 0.000431/0.001234 stay below ordinary nearby sample changes. Real MediaStream-only test graphs verify normalized phase, bounded two-source crossfades, cancellation and dense pickup/deposit/staging headroom without connecting speakers.

Session `collectible-review/` includes real keyboard and native-touch pickup/countdown/healing/expiry recordings, plus a separate powered fork/stage/merge recording. Videos are 960x540, H.264/AAC at 30fps: desktop 10.54s, touch 11.21s, switches 10.33s. Desktop/touch decoded peaks are -19.63/-19.67 dBFS. JSON traces preserve action-clock countdowns (expiry bracketed by adjacent rendered frames), <=7 historical ghost poses, unit sprite pitch, 2-to-3-heart healing and real HUD credit. The switch recording stages `1:0` with 2.98 seconds remaining and converts it while still powered without health loss. Readable pickup, ghost, healed and staged screenshots passed the bounded desktop/touch review. No user's active browser, deployment or ZIP was changed.

## Continuous, single-sentence tutorial

The tutorial now has 17 focused steps in one continuous scene, with no shrinking of caption text. Each sentence stays within one rendered line at the authored logical width. The original movement/time, jump, fork, staging, merge, coin-copy and permanent-reward curriculum remains. Each demonstration plays once and holds; Next waits for completion rather than skipping prerequisites or silently fast-forwarding.

All 178 unit tests and the strict production build pass. The 52-case focused browser selection has 49 applicable passing cases and three desktop-only skips for the touch portrait case. Two initial touch failures were test timing, not acceptance relaxations: coin pause now samples the live flight and pauses in the same animation frame; the expanded focus/viewport lifecycle gets a 60-second timeout instead of expiring at its final focus assertion. `tutorial-continuity-review/browser.log` preserves the first run, and `rerun.log` contains all eight passing confirmations of those two cases across four profiles.

Every one of 16 consecutive boundaries has zero changed world/HUD pixels outside the changed instructional strip (logical rows 44-79), with exact simulation, projectile, coin/flight and camera equality and incoming frame zero. This passes on Chromium, Firefox, WebKit and DPR3 touch. Four representative rendered replay incoming frames are also pixel/state-identical per profile; unit tests restore and rerun every complete incoming simulation/animation snapshot deterministically, including shared spatial-index references. Pause/resume, held-jump continuity, Previous, fresh/repeated keys, final exit, reentry, saved tuning/score isolation, music lifecycle and proportional hints remain covered.

Session `tutorial-continuity-review/` holds before/after desktop/touch layout images, all 16 captured end/start frame pairs per layout, exact comparison JSON and full real-control step-advance videos. Desktop is 29.50s and touch 35.07s, both silent 960x540 H.264 at 30fps. Their separate captures also confirm zero changed pixels at all boundaries and a final three-coin, full-health demo. Captions, hints and navigation fit the bounded desktop/touch review; no production preferences, user browser, deployment or ZIP was changed.

## Last-heart warning, personal-best HUD, Main menu, metallic coin pair and stronger recoil

All 178 unit tests and the strict production build pass. The 48 selected browser cases pass across Chromium, Firefox, WebKit and DPR3 touch after making the pending-flight menu test observe and pause the actual transition in one browser frame; its prior cross-process actionability delay sometimes allowed legitimate arrival credit first. The corrected metallic pair also passes eight focused cases across all four profiles.

Exactly one remaining health produces synchronized 500ms red-character/live-heart and 500ms normal-character/hidden-live-heart phases. Actual rendered pixels preserve sprite detail and transparency; hit silhouettes and protection visibility take precedence. Forward action time keeps warnings running while environmental time is frozen or reversed. Pause freezes the phase; reduced effects use a steady warning. Zero health and resets clear it. Real desktop/touch gameplay recordings reach one heart through accepted hits, escape, and show both unprotected warning phases while standing still.

HIGH SCORE uses saved bestCoins or a larger current legitimate run total, never tutorial coins. Pixel measurements cover short and long values, saved/live records, tutorial isolation and coexistence with low health. The measured logical right edge is fixed; a terminal "1" has the font's one-column right side bearing. Current coins and life anchors are unchanged.

Main menu preserves credited best coins but discards live flights, transitions and held inputs. Keyboard and touch navigation cover return to Tutorial and a fresh run, reload persistence, independent effects/music settings and zero active music sources on the title screen. The compact pause panel fits all three actions and settings.

Contact and arrival now share the original metallic ca-link, not the later deposit chord: 1568/4217Hz partials followed by 2352/4093Hz at 32ms, transposed down one octave for contact. Envelope automation, relative partials and timbre are identical; arrival retains upward streak pitches. Real production contact precedes HUD credit and arrival audio; independent budgets and cleanup remain bounded through rapid pickups.

Accepted body/projectile hits from either side use 288px/s initial recoil and 2400px/s² decay: 17.28px unobstructed travel over the unchanged 0.12s recovery, exactly twice the previous distance. Protected hits cannot stack recoil. Gates/support and exclusion from environmental time remain covered.

Session `hud-gameplay-review/` contains real gameplay warning videos, both warning-phase images, desktop/touch pause/restart images, corrected isolated coin-pair video and event traces. Audio was routed exclusively to MediaStream destinations with browser speaker output muted; warning review MP4s are silent. No physical listening/device claim, public deployment or ZIP update.

## Redesigned effects and opt-in chiptune music: `6cbcd193`

All 178 unit tests, the strict TypeScript/production build and 32 focused browser cases pass across Chromium, Firefox, WebKit and DPR3 touch emulation. This is not a full historical browser-suite or physical-device audition claim.

Accepted first/air jumps schedule identical voice/envelope shapes with every frequency multiplied by exactly 1.0594630943592953 for the second jump. Real gameplay records both launches, a clean rising fork without a landing impact, metallic contact and later HUD deposit, one accepted stage power-up, the merge bend and its completion thud. Separate simulation checks cover merge timing at 0.12/0.5 seconds, pause and cancellation. The recording ends after the final deposit's release, rather than cutting its tail.

Decoded isolated contact audio exceeds 0.012 short-window RMS; the deposit carries more than twice its energy. Contact remains once per origin and credit remains arrival-only. Independent cue budgets, sound-off, pause/reset and delayed-node cleanup pass. A deliberate 32-iteration rapid-pickup/action synthesis stress over the soundtrack peaks at -10.3 dBFS after mono downmix, with no clipped samples; this stress is not presented as ordinary gameplay.

Fresh and legacy preferences leave Music off. Explicit opt-in persists separately from effects, reduced motion and best coins. Reversing movement does not recreate or reverse the source. Pause/resume preserves position; restart, repeated tutorial entry/replay/exit, and disabling/destroying during deferred composition cannot leave stacked or late-playing sources. Keyboard navigation includes Music, and a canvas-width-based compact pause layout keeps all settings/actions inside the 480-pixel touch presentation.

The original "Curious branches" loop has 32 bars at 112 BPM: four eight-bar question/answer/bridge/return sections with lead, arpeggio, bass and restrained percussion. At 48 kHz it has exactly 3,291,429 frames (68.5714375 seconds). Release tails wrap across that boundary in the source buffer. Its raw peak is 0.06227 before the 0.65 music gain; the boundary step is 0.000431 versus a nearby maximum step of 0.004942. The approximately 72-second isolated recording crosses a full native loop handoff: 10ms RMS windows around the seam remain above 0.0073, and two-second passages one loop apart correlate at 0.956 after lossy Opus/AAC encoding. No gap or source restart occurs. Decoded soundtrack mono peak is -24.9 dBFS.

Session `sound-design-review/` contains the production `effects.mp4` and full-loop `music.mp4`, desktop/compact menu PNGs, accepted-cue/frequency traces, seam/headroom measurements and browser results. Both review videos are nonblank, changing 960x540 H.264/AAC at 30 fps. Every automated AudioDestination connection is redirected to an isolated MediaStream sink, with Chromium additionally muted; no background speakers or the user's tuning browser were used. Subjective listening on physical speakers/headphones remains a review step. Local only; no public release, ZIP update or leaderboard work.

## Smaller, higher keyboard hints: `df7c772`

The existing key cluster now renders uniformly at 68% of its previous size, with its opening anchor near 6% from the left and 23% from the top. On 960/1,920-pixel canvases, gameplay keys measure 40.8/81.6 CSS pixels instead of 60/120; the square cluster measures 133.28/266.56 pixels. Its bounds are approximately x5.94-19.82%, y22.78-47.55%, with the lower shadow ending near 48%. The tutorial uses the same scale/anchor and its slightly tighter existing spacing; even its longest caption's backing remains clear of the cluster. Nothing stretches to fill the reference rectangle's width.

The strict build and 16 focused browser cases pass across Chromium, Firefox, WebKit and DPR3 touch emulation. Checks now cover the target placement and natural proportions as well as canvas-relative sizing, fullscreen/letterboxing, camera-relative scaling, world pan/backtracking and demonstrated pressed states. Letterbox comparisons allow floating-point DOMRect differences below 0.00005 CSS pixels. No gameplay or eight-fork-limit behavior changed.

Session `hint-refinement-review/` contains matched small/large gameplay and tutorial PNGs and measured before/after JSON. The annotated screenshot was inline-only in the coordinating conversation; placement uses that coordinator's measured rectangle (x120-523, y260-545 on a 2006x1130 image), not a claim of direct access to the image. All captures use disposable speaker-isolated browsers. Local only; no public deployment.

## Canvas-scaled hints and eight-fork limit: `58b645e`

All 173 unit tests, strict TypeScript/production build and 28 focused browser cases pass across Chromium, Firefox, WebKit and DPR3 touch emulation. This is not a full historical browser-suite or physical-device claim.

Gameplay and tutorial key cells now measure 60 CSS pixels on a 960-pixel-wide canvas and 120 on a 1,920-pixel canvas; previously both measured 32. The key/canvas ratio is 30/480, with a separate relative-camera factor in gameplay. Coverage includes actual fullscreen, equal-sized letterboxed canvases in different windows, high-DPI positioning, pan/backtracking and demonstrated pressed states. Physical-origin checks allow the browser's 1/64-CSS-pixel layout quantization. Touch gameplay keeps its independent controls.

The simulation accepts eight forks above Main, rejects a ninth before any lineage/entity/reward/transition mutation, and permits another fork after merging down. Repeated direct calls and held input cannot extend or multiply the feedback. The pixel note reads `8 branch limit`, lasts 1.2 action seconds, and has a bounded two-world-pixel, 0.16-second shake. Reduced effects and zero shake amplitude suppress movement without suppressing the note. Pause/restart clear it. Existing impact-shake and shared-pixel connector checks still pass; the coin stress fixture retains 120 rewards using five targets across the legal eight forks instead of 40 forks.

Real keyboard and touch-button captures show the accepted eighth fork, rejected ninth, note expiration, merge to seven and return to eight. Coin representations remain identical across the rejection. Captured shake offsets stay between -2 and 2, and the actual note is visible in desktop and touch output. The event-aligned browser sampler observes the short pulse rather than racing a separately dispatched keypress; tutorial pressed-state checks use the longer first-lesson movement beat.

Session `hints-cap-review/` holds before/after gameplay/tutorial screenshots, measured dimensions, focused results and frame traces. Both review clips are decoded, nonblank, changing 30fps H.264/AAC: `cap.mp4` is 2.98 seconds at 960x540; `cap-mobile.mp4` is 4.60 seconds at 1440x810. Production audio is routed only to isolated MediaStream destinations with browser speaker output additionally muted. The user's active tuning browser is untouched. Local only; no public deployment, ZIP update or leaderboard work.

## Three-layer background stars: `1480363`

Four focused star-field unit tests, strict TypeScript/production build and all 12 rendering cases pass across Chromium, Firefox, WebKit and DPR3 touch emulation. Coverage includes native one-texel stars, final physical samples, two-axis parallax, reversal, target growth, negative/distant coordinates, deterministic cell boundaries and existing character/junction rendering. At the deliberately extreme 0.3 zoom and 1x output, individual world texels can fall between physical samples; no larger or blurred replacement pixels are introduced. Render-target growth admits the same GPU sample-edge ties as the existing world-pixel tests, while native pixels and stable physical samples remain identical.

Matched default-CRT desktop, touch and eight-branch/0.3-zoom screenshots preserve opaque foreground palette pixels and the HUD. Changes under translucent inactive copies/links follow the replaced background, not altered foreground geometry. The sparse field uses the existing two dim background purples; all playable rails, branch connectors, stage links, labels and entities remain.

In isolated 180-frame camera sweeps, mean draw preparation changed from 0.353 to 0.307 ms desktop, 0.489 to 0.421 ms touch, and 0.830 to 0.692 ms deep zoom. Whole-frame means were 27.63 to 28.02 ms, 45.85 to 46.51 ms, and 32.20 to 33.31 ms respectively: the small differences do not establish a throughput improvement, and these headless-browser/CRT measurements are not a 60-fps or physical-phone claim. The field adds no render target or shader pass and has bounded visible-cell work.

Session `starfield-review/` holds matched before/after PNGs, measurements, source-pixel comparisons, browser results and the silent 30fps H.264 `parallax.mp4`. Its controlled production-renderer camera sweep moves horizontally/vertically, holds, then reverses; held and restored views are identical. Automated audio is isolated, the user's active tuning browser is untouched, and no public deployment or ZIP update is included.

## Clearer pickups, forgiving hits and a gentler opening: `2677c9b`

**167 unit tests and the strict TypeScript/production build pass.** All 52 focused browser cases pass across Chromium, Firefox, WebKit and DPR3 touch emulation; the four predictive-pressure cases also pass after updating their measured bounds to the smaller hurtbox. This is not a full historical browser-suite or physical-device claim.

The served game's contact event was working, but its 55ms sine envelope was too quiet. The new 105ms descending triangle plink has a sustained body; decoded production recordings measure about 9-10dB higher short-window contact RMS than the baseline. The unchanged 220ms arrival resolution carries roughly four times the contact cue's energy. Browser checks decode actual isolated audio recordings, rather than treating oscillator creation or nonzero samples as sufficient evidence. Contact remains immediate and once per origin, including queued flights; only arrival credits the count. Separate cue limits, mute/reset/pause and legacy preference preservation remain covered.

The 0.7-second pull now blends a nonzero launch velocity into increasing cubic acceleration. Native rendered gold-pixel centroids move toward the HUD in the first fixed step across three pan/zoom/output-scale cases. The real desktop pickup travels 8.06 logical pixels over its first 50ms, versus 4.47 before, with intermediate coin pixels visible on desktop and the zoomed mobile branch. Reduced effects still use a non-travelling fade.

The centered damage box shrank from 26x27 to 20x21, leaving art, pickup, movement and support dimensions unchanged. Body/projectile edge misses, definite hits, both directions, repeated protection, map/gate limits and ramp support are covered. A real hit shows white, danger-red, then the existing blink in successive rendered frames, with preserved transparent silhouette; catch-up cannot skip the first two frames. Reduced effects suppress them. The captured recoil is exactly 8.64 pixels away from the projectile while environmental time stays at 1.1; held right input can still advance world time while recoil briefly displaces the player left.

The opening now has two enemies rather than three. Across the same 16 seeds:

| Distance window | Before enemies/chunk | Now enemies/chunk | Before mean gap | Now mean gap |
| --- | --- | --- | --- | --- |
| 0-3,840 | 3.586 | 3.039 | 128.0 px | 151.6 px |
| 5,760-9,600 | 4.234 | 4.109 | 112.9 px | 116.2 px |
| 19,200-23,040 | 4.719 | 4.695 | 101.7 px | 102.1 px |

Early density falls about 15%, while late density changes by only 0.5%. Every sliding triple still contains a shooter across chunk seams and tuned movement-envelope extremes. Predictive aim, timing variation and projectile speeds are unchanged. The tutorial remains authored separately.

Ambient audio's control, continuous oscillators and preference plumbing are removed. Restoring historical `music: true` or `ambient: true` cannot create ambient sound in gameplay or tutorial; remaining preferences and the coin record survive. Keyboard settings navigation and reload/focus-loss behavior pass.

Evidence is in session `pickup-feedback-review/`: baseline/current early frames and decoded audio, density JSON, all browser logs, `hit.json`, exact white/red/blink PNGs and the labeled `hit-frames.png`. The three H.264/AAC review clips are `after.mp4`, `after-mobile.mp4` and `hit.mp4`, all 30fps with nonblank changing decoded frames and unclipped audio. Local only; no deployment or ZIP update.

## Shared coin value, predictive shots and safe switch exits: `5810c7a`

**156 unit tests, strict TypeScript/production build and 44 distinct focused browser cases pass.** Browser evidence combines the initial run with targeted fixture corrections across Chromium, Firefox, WebKit and DPR3 Chromium touch emulation. This is not a physical-device or full historical browser-suite claim.

The coin exploit reproduced with real controls: 10 opening coins became 40 after one three-level fork/merge cycle, then 160 after another; touching one original paid 16. The same desktop and mobile routes now show **10 -> 40 -> 10 -> 40 -> 10** world representations, and contact/arrival produces exactly one credit. Unit coverage includes shared provenance across nested/repeated forks, pending/airborne/collected states, sibling collection, child-only survivors, unrelated overlapping coins, conversion-drop clones, separately earned drops, future chunks and eviction/rewind. All generated path coins use walking height; 24 idle phases on main and nested ramps are collected while grounded.

At the default 121 px/s running speed and unchanged 128 px/s projectile speed, the first main-source shot moved from birth 0.8 to 0.2032 environmental seconds. Its original direct aim missed all measured upper routes. Earliest-feasible predictive aim now intersects those routes, while a jump timed after emission avoids that same committed trajectory:

| Vertical separation | Old minimum normalized body separation | New running route | New jump route |
| --- | --- | --- | --- |
| 40 px | 1.2019 | 0.0444 | 2.8276 |
| 58 px | 1.6464 | 0.0036 | 2.7006 |
| 116 px | 3.1217 | 0.0463 | 2.3583 |
| 160 px | 4.2824 | 0.0573 | 2.0273 |

A value at or below 1 intersects the combined collision bounds. Real keyboard-driven default gameplay likewise records first-shot intersection (health 3 -> 2) and a jump evasion (health stays 3). Tests cover stationary/equal-speed/near-degenerate/unreachable/expired interception, fixed saved aim, variable bounded intervals, signed-cycle determinism, firing-rate scaling, no backfill, exact fractional muzzles, retirement, replay and chunk regeneration. Existing dense encounters and the every-spatial-triple shooter guarantee remain covered.

Forking directly from patrol, jumper and shooter switches previously lost health on the first lift step. Scoped body departure now keeps health unchanged, including overlapping switches and moving poses; ordinary bodies and existing projectiles still hurt. Tests restore damage after clearance/return and after an early horizontal exit/reversal, and freeze an in-progress exit during pause. The real-control body-only demonstration uses the normal Tune import with firing rate 0.25, delaying shots beyond the approach: it has three hearts and no prior hit protection before and after the fork. Separate default-rate recordings demonstrate projectile danger.

Four actual intermediate coin-flight frames and the HUD endpoint remain visible through camera pan/zoom and desktop/mobile output scales. Violet hollow switches, gold coins and cyan filled switches are distinguished in actual palette/CRT output at native and enlarged scales. The tutorial's first shot still moves forward, freezes, reverses and is jumped over without damage.

Contact emitted one immediate 55ms light plink per claimed origin; HUD arrival emitted a separate, fuller 220ms rising cue and incremented the count. Queue/overlap/reversal checks prevented retriggers. Browser synthesis checks verified independent throttles, bounded polyphony and mute/pause/reset cleanup. Captures traced production oscillator starts and recorded both endpoints through isolated MediaStream destinations; background speakers remained disconnected. Measured contact RMS was about 0.0027-0.0028, versus 0.0175-0.0176 at arrival. The user still found contact inaudible; that quiet envelope is superseded above.

Session evidence is in `coin-provenance-review/`: `before.json`, `after.json`, `after-mobile.json`, `pressure-before.json`, `pressure-after.json`, `gameplay.json`, pixel frames/palette captures, browser logs and `media.json`. All five MP4s contain H.264 video at 30 fps and AAC audio, with nonblank changing decoded frames: `after.mp4` (6.76s, 960x540), `after-mobile.mp4` (8.56s, 1440x810), `pressure-hit.mp4` (2.50s), `pressure-dodge.mp4` (2.51s), and `switch-exit.mp4` (1.37s). The last three are 960x540; overall peaks are -29.0 to -22.6 dBFS.

The initial new browser route measured the local jump offset as world height; the corrected assertion includes the actual configured lane height. Switch arrival now releases normal input at the observed moving target rather than overshooting during host polling. The body-only scenario was strengthened to prevent post-hit protection from masking its result. No production collision or rendering threshold was weakened to satisfy these fixtures.

Local revision only: preview remains `http://127.0.0.1:4173/`; no public deployment or ZIP update. The additive fork-reward interpretation in the historical section below is superseded.

## Visible coin pickups, forked coins and denser encounters: `7f1d27a`

**141 unit tests, strict TypeScript/production build and all 32 focused browser checks passed.** Browser coverage spans Chromium, Firefox, WebKit and DPR3 Chromium touch emulation, not physical devices or the full historical browser suite.

Coins are now the sole objective: one physical coin adds one on HUD arrival. Tests cover untouched resting coins never auto-collecting, contact-only deduplicated launches, delayed/exactly-once arrival credit, bounded overlapping flights, pause/reversal, game-over cancellation and clean tutorial exit/restart. New `bestCoins` records ignore historical mixed scores while retaining sound/music/reduced-effects preferences. Actual results/restart/storage are exercised in all four browser profiles.

Floating path coins have deterministic irregular reachable placement outside full enemy movement envelopes, signed-time bob/spin, and no drop gravity. Unit checks cover seed variation, frozen/exact reverse poses, recursive source-layer copying, preserved drop velocities, pending/flight exclusion, merge conservation, future sections on existing branches and no resurrection after cache eviction/backtracking. Real control-driven desktop/mobile captures show 10 source coins becoming 30 across three independently collectible branches.

The missing-flight defect reproduced as **zero intermediate gold pixels despite working delayed count/audio**. Phaser 4 was queuing the pickup texture's drawing without submitting it. Explicit `draw(...).render()` fixes the actual render path, with no preference workaround. The final browser probes sample four intermediate ages at three pan/zoom/output-scale combinations in every profile, then the fixed HUD endpoint. Real pickups also check drawn coin pixels, arrival timing, health and increasing counts; reduced effects retain the non-travelling alternative.

The final chime tests verify rate/polyphony bounds, mute, pause and reset. An initial WebKit assertion assumed `ended` events in a speaker-disconnected graph; it now observes explicit disconnection too. A nested-merge test also now waits for actual settlement rather than an already-positive path-coin count. No production behavior was weakened to satisfy those fixtures.

Enemy frequency increases without changing movement, fire-rate or projectile-speed tuning. The opening is now crawler X232, shooters X322/X388. Across 16 seeds, the first eight chunks more than double their average encounter count:

| Window | Before encounters/chunk | Now encounters/chunk | Before mean center gap | Now mean center gap | Now shooter share |
| --- | --- | --- | --- | --- | --- |
| 0-3,840 px | 1.70 | 3.59 | 274.4 px | 128.0 px | 53.6% |
| 5,760-9,600 px | 2.54 | 4.23 | 187.8 px | 112.9 px | 58.3% |
| 19,200-23,040 px | 3.22 | 4.72 | 148.1 px | 101.7 px | 63.2% |

Every sliding triple includes a shooter across 16 seeds x 80 chunks, including seams and tuned movement-envelope extremes. Checks also cover reversed query order and chunk 100,000 without prior traversal. Full-envelope clearance remains at least 40 pixels; irregular counts and gap variation remain. Authored tutorial scenarios stay isolated from ambient path coins and the denser generator.

A batched desktop/mobile visual review covers the coin-only HUD, recognizable intermediate flights, nested copies and denser opening. Session artifacts in `coin-review/` include the opening/nested screenshots, flight-sequence sheets, four intermediate frames plus impact per recording, `evidence.json`, and `browser-acceptance.log`. The H.264/AAC MP4s are 30 fps: `coin-pickup-desktop.mp4` (4.91 seconds, 960x540), `coin-forks-desktop.mp4` (5.68 seconds, 960x540), `coin-pickup-mobile.mp4` (6.34 seconds, 1440x810), and `coin-forks-mobile.mp4` (7.00 seconds, 1440x810). They contain the actual production chime, recorded through isolated MediaStream destinations with speakers disconnected and Chromium additionally muted; measured peaks are -31.2 to -26.4 dBFS, not silent or clipped.

The local preview remains `http://127.0.0.1:4173/`. No public deployment or ZIP update is included.

## Guided tutorial, opening graph and jumpers: `7f80dcc`

**124 unit tests and strict TypeScript/production build passed.** The focused cross-browser acceptance covers 176 distinct applicable checks across Chromium, Firefox, WebKit and DPR3 Chromium touch emulation; 12 profile-specific cases are intentionally skipped. Suites cover tutorial, opening/icons, jumpers, keyboard menus, tuning, fork visibility, projectiles, native pixel rendering, double jump, black letterboxing and eased geometry. This is not a full-suite or physical-device claim.

The broad run initially passed 172 checks with three fixture failures: Firefox sampled the opening before the post-Tune resize rendered; a touch test spent its one-second replay window in actionability waits; and a five-entry native-touch scenario exceeded its 30-second budget. The corrected opening suite passes all 12 cases, and the final tutorial suite passes all 33 applicable cases, including a new portrait regression. The latter uses immediate native input for the early-Left window and a 60-second multi-entry budget, without relaxing gameplay thresholds.

All five one-shot demonstrations use the actual simulation, renderer, atlases, character animation, keycaps and CRT/palette pipeline. Evidence follows the same emitted shot forward/frozen/reversed and over a successful jump, then real visible-enemy fork/contact staging/merge/coin rewards. Right/Next, Left/Replay, first-second Previous, holds, pause/focus/size recovery, native shortcuts, repeated entry and clean normal play are covered. Text pixels stay screen-centered; all captured adjacent lessons retain exactly zoom 0.88 and camera origin `(126.08, 184)`. No demo scores/preferences leak into a run.

A batched desktop/mobile visual pass caught portrait navigation overlapping the short canvas's action area. Portrait tutorial controls now sit just below the canvas, retaining full 44-pixel targets; confirmation covers 390x844 and 320x480 DPR3 layouts. Normal keycaps remain world-anchored and pan away/back. Opening pixels reach the left edge without moving the starting player; full-body blocking keeps held-left from changing time or score. Normal how-to and time-direction captions are absent, including the former bottom indicator's visibility exclusion.

Only crawlers, shooters and jumpers generate across 16 seeds and 80 chunks per seed. The first crawler/shooter centers are X232/X424. Full motion envelopes maintain at least 40 pixels of separation across seams at crawler radius 0/24/60 and jumper distance 0/80. Realized windows retain strong variation:

| World X window | Mean center gap | Mean envelope clearance | Encounters/chunk | Shooter share | Gap interquartile width |
| --- | --- | --- | --- | --- | --- |
| 0-3,840 | 274.4 px | 203.8 px | 1.70 | 17.0% | 161 px |
| 5,760-9,600 | 187.8 px | 122.1 px | 2.54 | 25.5% | 76 px |
| 19,200-23,040 | 148.1 px | 93.1 px | 3.22 | 47.3% | 58 px |

Jumper checks cover seeded left/right landings, bounded reflection, negative-time continuity, frozen/reversed midair poses, zero/max tuning, airborne collision, reachable moving switches, lower-copy danger and per-copy nested rewards. Browser coverage adds actual controls and 192 per-target viewport-edge comparisons including mirrored jumper pixels. Tune's new jiggle/height/distance controls participate in atomic restart/export/reset; strict v1/v2/v3 migrations retain historical values and v4 adds only the jumper defaults. Every pre-existing shipped value was compared against `c4d5c5f` and remains unchanged.

Shared 16x16 branch/merge glyphs follow the Git silhouettes with hollow nodes, a straight left trunk and distinct stepped side connections. Pixel checks at 13/16/32 sizes verify the holes and trunk, with identical paths in touch controls and tutorial/normal keycaps. The concise README remains 404 words, with guided-lessons wording and the exact new tagline.

Headless validation previously exercised the real audio engine and could reach the speakers. Every browser spec now installs test-context-only destination interception, verified by a silent `OfflineAudioContext` render. Review captures also launch Chromium with `--mute-audio`. Production audio and the user's saved preferences are unchanged; only owned disposable browsers are closed.

Session evidence is in `combined-review/`: desktop/mobile/portrait screenshots, `git-icons-review.png`, `evidence.json`, and silent 1280x800 H.264 MP4s at 30 fps: `tutorial-five-lessons.mp4` (25.37 seconds) and `jumpers-default-tuned-reversed.mp4` (30.07 seconds). The latter shows default and taller/wider/slower-anticipation hops, both directions, freeze and rewind. Logs: `final-browser-acceptance.log`, `opening-final.log`, `tutorial-final.log`. The local preview remains at `http://127.0.0.1:4173/`; no new public deployment or ZIP was requested.

## Moving crawler switches: `c4d5c5f`

**105 unit tests, strict TypeScript/build and all 40 targeted browser checks passed** across Chromium, Firefox, WebKit and DPR3 Chromium touch emulation. The browser run covers `fork-coverage`, `render`, `tween-render` and `projectiles`; this is not a full-suite or physical-device claim.

Three focused unit cases cover contact at the current patrol position instead of the old spawn center, positive/negative frozen environmental time, two fork depths, nested-ramp support height and stage-burst emission origin. Both stale-center contact cases failed before the fix. A renderer probe checks 16 frames per browser target: staged/unstaged rings, connector strokes, highlights and actual motion-tracker anchors on one/two forks, moving forward, frozen and reversed.

Real keyboard routes in every browser target create a nested fork, move forward, freeze, reverse, touch the moving crawler switch and backtrack with its stage intact and all three hearts remaining. Visually reviewed desktop/mobile-layout captures show the ring and both crawler copies vertically aligned; saved as `crawler-review/desktop-staged.png` and `crawler-review/mobile-staged.png` in session files. Acceptance log: `crawler-browser.log`.

The persistent local preview was restarted and verified at `http://127.0.0.1:4173/`. All v3 defaults, immutable fork coverage, source-owned projectile behavior and other enemy positions remain unchanged. Source/build only: no public deployment or ZIP update.

## Visible-only fork coverage: `4ee63ac`

**102 unit tests, strict TypeScript/build and 100 targeted browser checks passed**, with 12 intended CDP-only skips. The browser run covers `fork-coverage`, `browser`, `projectiles`, `render`, `tween-render`, `jump` and `tuning` across Chromium, Firefox, WebKit and DPR3 Chromium touch emulation. This is not a full-suite or physical-device claim.

Each accepted fork snapshots only the displayed enemy/switch identities. Six focused units cover copied/nonexpanding coverage, cache eviction and regeneration, reversal, rejected forks, uncovered top patrol/shooter damage, top-source firing, refork/contact staging, merge propagation through an older uncovered branch, and source retirement versus an uncovered parent's still-valid replay history. Existing transaction/geometry scenarios now supply their intended visible targets explicitly instead of relying on unlimited top safety.

Each browser target compares 144 actual before/after rendered images: shooter bodies, moving patrols and switches at all four view edges, zoom 0.88/0.3 and output scales 1/3. Coverage matches whether the sprite contributes displayed pixels, including when an entity is drawn into overscan but entirely outside the canvas. Pan after the fork never changes the captured set. Initial acceptance caught a subpixel bounding-box false positive; coverage now checks nearest-neighbor physical samples against source alpha instead of geometric overlap alone. These checks concern the gameplay composition, not cosmetic CRT/glow fringes.

Real keyboard routes in every browser target encounter a shooter absent from the original fork's coverage, observe its active top source and airborne shot, then create a new fork, touch its switch and merge into the original branch. The receiving shooter converts while main remains active; original coverage does not grow. Desktop and mobile-layout captures are preserved in session files under `fork-coverage-review/` (`desktop-uncovered.png`, `desktop-staged.png`, `mobile-uncovered.png`, `mobile-staged.png`). Acceptance log: `fork-coverage-browser.log`.

Already-airborne shots keep the existing independent-flight rule: converted/hidden/removed sources' shots last only until the next birth/expiry boundary. Merging back to an **uncovered, living** top shooter does not retire its legitimate replay path. The source defaults, encounter progression, permanent rewards, common pixel rendering and letterboxing remain unchanged. This is local source/build work; no public deployment or ZIP update was made.

## Varied encounter progression and final input boundaries: `0a434dc`

**96 unit tests and strict TypeScript/build passed.** Across the focused browser runs, 122 distinct applicable checks passed and six CDP-only cases were intentionally skipped. The final 60-case menu/projectile rerun passed across Chromium, Firefox, WebKit and DPR3 Chromium touch; the other 62 checks cover general gameplay/recovery, double jump, native touch ownership, exact world-pixel rendering and eased geometry/shake. This is not a full-suite or physical-phone claim.

Realized generation measurements use 16 fixed seeds, eight chunks per distance window, and include gaps across chunk seams:

| World X window | Mean center gap | Mean motion-envelope clearance | Encounters/chunk | Shooter share |
| --- | --- | --- | --- | --- |
| 0-3,840 | 262.8 px | 220.6 px | 1.77 | 9.3% |
| 5,760-9,600 | 171.8 px | 133.6 px | 2.77 | 26.3% |
| 19,200-23,040 | 134.6 px | 100.3 px | 3.54 | 46.6% |

Center-gap 10th/90th percentiles are 132/448, 92/268 and 82/203 pixels respectively; interquartile widths remain 155, 90 and 59 pixels rather than tiny grid jitter. Every checked motion envelope has at least 40 pixels of clearance, including seams at patrol radii 0, 24 and 60 across 80 chunks per seed. The 640-pixel maximum center gap, variable counts, bounded cache and exact regeneration after distant queries, reversal and nested branch actions are covered. The new opening-density regression failed against the old generator before implementation.

Projectile scenarios now find actual shooters rather than assuming chunk 1's first enemy is always one. The real-control fixture uses a naturally occurring early shooter (seed 116), forks away from the widened opening spinner, and waits for the requested depth as well as completed lift. Its changed firing timestamp exposed subtraction-rounding at exact expiry: checking absolute birth/expiry timestamps now consistently retires converted/removed-source flight at the boundary. Already-airborne shots still survive independently only until their next birth/expiry boundary; living lower counterparts remain active.

Final shortcut checks also cover releasing Control before a held Space. The original rejected activation is retained through Space's native keyup click, preventing an accidental start without canceling the shortcut. All 52 menu cases pass, including this cross-browser regression.

A bounded, keyboard-controlled desktop/mobile-layout route traveled from X64 to roughly X6,840 without teleportation, altered tuning or damage. Opening captures show four rendered copies and no nearby shooters; later captures show ten copies and two active lower shooters, with switches only above. Both layouts retained all three hearts and reported no runtime errors. Session evidence: `generation-distributions.json`, `generation-review/evidence.json`, four opening/later screenshots and `input-projectile-final.log`. Existing v3 defaults are unchanged. Source and build remain local; the public site and ZIP are unchanged.

## Keyboard menus and readiness-gated start

**92 existing unit tests, strict TypeScript/build and all 48 keyboard-menu browser cases passed** across Chromium, Firefox, WebKit and DPR3 Chromium touch. The broader `browser` suite also passed its 41 applicable cases, with three CDP-only skips. Keyboard acceptance covers six starting keys, held/repeated input, native shortcuts and IME, all jump-particle Tune sections, keyboard export/Reset, pause/settings/results, notice dismissal, loading, failed artwork recovery and undersized viewports. The starting key is consumed until release; no gameplay action leaks from it.

Cross-browser acceptance caught Firefox stripping modifiers from a native button-generated click. Start now checks the initiating key state as well as the click flags without intercepting browser shortcuts. The image-failure fixture now rejects every loader retry until recovery is explicitly enabled, and the full native Tune traversal has a 60-second test budget for slower touch rendering. No defaults, physics or pixel rendering were changed. This is local source/build work, not a public deployment or package update.

## Double jump, black letterboxing and top switches: `041fa27`

**92 unit tests, strict TypeScript/build and 55 targeted browser checks passed**, with nine intended CDP-only skips in the 64-case browser run. The browser run covered `jump`, `letterbox`, `projectiles`, `tuning`, `render` and `tween-render` across Chromium, Firefox, WebKit and DPR3 Chromium touch emulation. This is not a claim that every browser suite was rerun or that physical phone hardware was tested.

Double-jump checks cover fresh release/press, held input, no third jump, rising/falling second launches, physical-landing reset, and no reset from a branch/merge alone. Measured per-launch tap/full heights retain the 2:1 envelope across default and extreme gravity/height pairs. Native touch plus keyboard ownership, same-tick edges, live zero controls and pause are covered. Acceptance caught a launch pose advancing once after pause; moving that pending advance to the next unpaused animation update preserves both the drawn pose and second-jump restart.

Particle checks cover absolute emission origins, survival after support removal, forward-only lifetime, pause/reversal, independent zero settings, reduced effects and the 128-particle bound. A separate real-control desktop/mobile pass observed second jumps above 81 world pixels with active burst/trail particles while environmental time stayed zero. The silent H.264 recording `jump-review/double-jump-gameplay.mp4` is 9.03 seconds at 1280x800 and 30 fps.

All existing values match the complete `(5)` attachment exactly. Only the three new particle groups and schema version 3 were added. Strict v1/v2 migration, fresh initialization, Reset and an actual downloaded v3 export were verified; no active user tuning page was manually reset. Session evidence includes `jump-review/evidence.json`, `defaults-export.json` and the desktop/mobile screenshots.

Real screenshot samples outside the canvas are opaque `[0, 0, 0, 255]` at desktop/wide and mobile portrait/landscape sizes, including Tune-open layouts. The canvas retains near-black-purple ink and its exact source-ink mapping; native-grid and final-display integrity checks remain unchanged. Aspect ratio, sizing and control layout are unchanged.

Top-shooter cases cover ordinary-height staging, absent top bodies/emissions, active lower counterparts, nested forks, every merge level, rewind and stable source ownership. Rendered projectile samples match the actual lower muzzles, and the control-driven three-fork capture shows three living lower shooters and one switch-only top copy. Already-airborne flight survives conversion, top-only status or branch removal until the next birth/expiry boundary. Converted/removed sources never replay; a temporarily hidden living source can emit again only after becoming lower and crossing a genuine firing event.

These changes are local source/build work. The public deployment and existing ZIP remain unchanged.

## Previous source defaults and merge landing shake: `641ee16`

The complete `forking-hell-tuning-v2 (5).json` preset supplies fresh-load and Reset defaults, superseding the earlier `(3)` file. Source JSON, strict parsing, fresh browser initialization, Reset after restart-required edits, and an actual downloaded export all match every supplied value. Scanlines remain disabled with depth 0.16 and spacing 4.75 retained; HUD/splash strength remains 1.

**80 unit tests, strict TypeScript/build and 104 browser checks passed**, with 12 intended skips in the complete 116-case browser run. The actual tap/full jump apexes retain the 2:1 envelope at 28/56 world pixels. Landing feedback cases cover empty and multiple-target merges, held chains, release, pause and restart. The renderer checks the bounded two-world-pixel pulse, reduced-effects suppression and zero shake-induced motion fringes/environmental time. The pulse starts at merge completion, not acceptance or individual target conversion.

Default-dependent fixtures now use configured durations/speeds or explicitly pin their scripted reproduction settings. The faster collapse exposed a keyboard-release test's stale remote snapshot; it now observes the accepted collapse at the actual keyup event, matching the native cancellation test. No input mechanics were changed. The final review ran in an isolated browser, without manually resetting the user's tuning tab.

Its stronger CRT settings differ from those used for the historical performance comparison below; those timings are not measurements of this new preset. This is a local source/build update, not a new ZIP or public deployment.

## Projectile and CRT follow-up: source commit `32a9980`

That source and production build introduced the projectile/CRT fixes below. **They were not a new ZIP or public deployment.** The previous published release and package evidence are retained separately below.

- **77 unit tests, strict TypeScript and the production build passed.**
- **100 browser checks passed, 12 intentionally skipped**, in the final complete 112-case run after shader optimization: Chromium, Firefox, WebKit and DPR3 Chromium touch. The skips are CDP-only touch/GPU-budget cases outside their supported projects. Exact native-grid, palette and final-sample checks retain their integrity thresholds.
- Nine projectile regressions cover fractional eased muzzle origins, frozen/reverse traversal, live re-emission, permanent conversion, source/branch ownership, cleanup and collision suppression. Unknown historical firing events are no longer synthesized from current geometry.
- At conversion, inactive shots retire immediately. **Already-airborne shots may finish only their existing flight, retiring permanently at the next birth or expiry boundary.** They cannot replay afterward; live copies on other branches remain independent. Rendering and swept collisions both honor retirement.
- A real keyboard-controlled nested-fork/reversal/conversion capture observed ten births: maximum first-observation muzzle discrepancy was 0.263 world pixels, with zero airborne-origin changes. The silent H.264 recording is 15.47 seconds at 1280x800 and 30 fps.
- Every CRT amount produces distinct low/default/high shader output in gameplay and intro. Checks cover disabled-parent value retention, reduced/mobile/HUD overrides, exact disabled restoration, default luminance and scoped GPU-warning recovery. Defaults and complete v2 compatibility are unchanged.
- A timing-sensitive native cancellation test was corrected to inspect the accepted collapse at the actual pointer-cancel event, rather than an earlier remote snapshot. No production input behavior was changed for that correction.

### Matched default CRT performance

The isolated harness used the same headless Chromium, macOS hardware, 1440x810 output, fixed three-lane scene and 0.65 zoom. Each sample measured 240 frame intervals after 60 warm-up frames; both final runs completed 300 actual renders with no browser runtime errors. User tabs were not changed.

| Shader | Mean interval | 95th percentile | Approximate rate |
| --- | --- | --- | --- |
| Prior release `1a5321a` | 24.443 ms | 33.4 ms | 40.9 fps |
| Final optimized source | 24.652 ms | 33.4 ms | 40.6 fps |

The 0.85% mean difference does not show a material default-path regression in this bounded comparison. It also does **not** establish universal 60-fps performance. Higher-cost extremes and real phone hardware remain limitations.

The initial manual bilinear implementation did regress the matched default path: prior-release means were 24.24/24.86 ms versus 29.65/29.30 ms. It was replaced by ray interpolation and four cached narrow/wide shader variants, preserving fractional optical control without resampling world pixels. An intermediate 16.666-ms result was rejected because a missing shader-template marker prevented completed rendering; the corrected harness checks render counts and runtime errors. Only `crt-matched-verified.json` represents the selected shader's final comparison.

Session evidence includes `crt-final-comparison.png` (final off/shipped/strong desktop/touch gameplay and intro), `crt-strong-v2.json`, `projectile-replay.mp4`, the matched result and its isolated harness. The earlier 96 per-control captures and their performance values predate the final sampling optimization; they are not final-shader performance evidence.

The updated simulation benchmark records mean/p95 step times of 0.00544/0.01417 ms at depth 8, 0.01124/0.02300 ms at depth 64 and 0.02621/0.03883 ms at depth 256. Actual forward traversal across 200 chunks retains 2,071 shot-history records while the chunk cache remains 24. Nearby queries and coin integration stay bounded, but retained history is intentionally not constant-memory.

## Previous published release: `1a5321a`

### Executed checks

- Strict TypeScript and Vite production build passed.
- **67 unit tests passed**: signed time, gates/transition contacts, reversible projectiles, character/camera behavior, strict v2 and historical v1 migration, independent 0.8-second lift/0.2-second collapse, recursive permanent rewards and depth 8/64/256. Coin checks cover no reward before impact, exactly-once conversion, pause/reversal, ramp-to-parent ownership, collision separation and a bounded solver conserving rewards through 256 merges.
- Variable-jump cases measure actual apexes at gravity/height pairs 850/38, 150/120 and 1800/12, with 0.15-world-pixel fixed-step tolerance. Minimum taps reach half full-held height; intermediate holds are monotonic. Moving supports do not add jump energy. Held input does not auto-jump after landing.
- **83 source browser checks passed**, nine intentionally skipped: Chromium, Firefox, WebKit and DPR3 Chromium touch emulation. Only three Chromium-CDP touch cases skip in each non-CDP project.
- **67 checks passed against the exact extracted production ZIP**, 25 intentionally skipped: the same nine non-CDP cases plus sixteen source-only renderer fixture cases. No fixture or mutation hooks ship in the ZIP.
- Real-renderer checks compare 64 zoom/pan/physical-scale combinations per project: exact native patches, exact filtered source-to-display palette mapping (including observed old sprite-ink texels), and zero final nearest-sample mismatches outside documented GPU edge ties. The 0.3-zoom/scale-1 case retains 50 eligible sampled pixels after exclusions; the coverage guard is greater than 40, not a relaxed color-mismatch threshold.
- Early/mid/late geometry checks cover lifting and collapsing main/nested/backtracked forks at two zooms. Support samples, commit centers and bright platform joins agree. Activated atlas comparisons preserve silhouette/alpha and unrelated targets.
- Integrated CRT checks verify static optics, exact output restoration when disabled, independent motion/CRT toggles, pause/reset behavior, high-refresh pose retention and camera-independent geometry anchors. This is integrated evidence, not a claim based solely on the effects author's isolated suite.
- Keyboard-only menus, focus restoration and input clearing pass all engines, including explicit Safari tab stops. Native touch verifies simultaneous actions/cancellation, pressed states, editable tuning fields, and tap/full apexes within 0.4 pixels of 19/38.
- Packaging is deterministic across local/UTC time zones. The final ZIP contains twelve files, including the local pixel font, artwork and license/upload documents. Public files were checked for private paths, credentials and reference/prototype material.

The reviewed ZIP is **430,099 bytes**, SHA-256:

```text
67e86daa1c8554e45d3a032b9d07f383a8461f6762e68849f18c7c63a4d40846
```

Desktop, landscape/portrait touch, activated lineage, Tune, pause/results and coin-spread screenshots were captured from the live game. A 15.83-second, 1280x800, 30-fps H.264 MP4 shows four controlled lifts, eight conversions on successive landings, separated coin piles and returning to collect. It uses an imported 0.8/0.2 timing preset; shipped defaults remain 0.34/0.34. Capture is silent and uses real game controls, not a renderer fixture. A longer control-driven run reached X=1373.5 before normal game over, with captures across the varied playfield.

### Measurements, not device guarantees

On the macOS arm64 development host with Node 24.3.0, `node scripts/benchmark.mjs` recorded:

| Branch depth | Mean simulation step | 95th percentile |
| --- | --- | --- |
| 8 | 0.00582 ms | 0.01462 ms |
| 64 | 0.01148 ms | 0.02321 ms |
| 256 | 0.02682 ms | 0.03917 ms |

These are **simulation-only** measurements over 5,000 steps, not full rendering benchmarks or worst-case coin-pile timings. Local shot queries returned five records. Exploring 200 chunks increased retained shot records from 5 to 1,477 while the chunk cache stayed at 24, illustrating intentionally non-constant retained history. The coin solver integrates at most 96 selected coins and examines at most 3,072 neighbor entries per step; extreme piles are time-sliced.

Sequential Chromium samples of a three-lane scene measured 120 requestAnimationFrame intervals each:

| Display | CRT | Mean frame interval | 95th percentile |
| --- | --- | --- | --- |
| Desktop 1280x800, DPR1 | On | 16.67 ms | 16.80 ms |
| Landscape 844x390, DPR3 | On | 25.00 ms | 33.40 ms |
| Same landscape | Off | 16.67 ms | 16.70 ms |
| Portrait 390x844, DPR3 | On | 16.67 ms | 16.70 ms |

**The high-DPR landscape CRT case was about 40 fps, not 60.** Disabling CRT restored approximately 60 fps in that capture. These are host/browser observations, not isolated GPU timings, a worst-case firefight benchmark or phone performance guarantees. No output downsampling was introduced to disguise the cost.

### Remaining external evidence

Actual iOS/Android hardware testing is not available from this environment. Emulation and desktop WebKit are not substitutes for real mobile Safari, thermal, battery, touch-latency or GPU evidence.

The real itch.io iframe cannot be validated until the author signs in, completes security verification and uploads the ZIP. Jam eligibility and submission remain separate user decisions. GitHub Pages availability should always be checked against the live deployment, not inferred from a successful local build.

The large-bundle warning is expected: Phaser accounts for most of the approximately 1.46 MB raw / 396 KB gzip JavaScript. No claim of constant memory, universal 60 fps or guaranteed Game Off eligibility is made.
