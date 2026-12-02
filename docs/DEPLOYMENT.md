# Static deployment and HTML5 distribution

## Leaderboard work is not publicly activated

The local source now includes the real recorder, client and score UI. The released Pages and itch builds remain unchanged. The normal Supabase service is deployed with public admission, verification and publication disabled and an empty launch board. No service-role key or operator capability belongs in either static distribution; per-run guest capabilities exist only in browser memory.

Builds verify generated visibility metadata and the canonical ruleset identity. Regeneration is a reviewed source change, not automatic acceptance of a changed verifier. A leaderboard release must coordinate its stored ruleset, client build and both distributions; public activation remains a separate approval gate. See [architecture](ARCHITECTURE.md#guest-leaderboard-lifecycle) and [measured limitations](VALIDATION.md#integrated-leaderboard-private-acceptance).

## Local admin replay inspection

Viewer source is public; run evidence is private. Nothing below activates admission, creates an export endpoint or grants database access. Visible leaders retain their full evidence. Departed/removed runs retain it only through the configured review window; after cleanup an export is impossible. Keep required review exports privately, outside the repository, `public/`, build output and release directories.

Start the local inspector with `npm run replay:viewer`, then open `http://127.0.0.1:4175/`. It cannot fetch runs or accept credentials. Open a `.fh-replay.json` file; Play/Pause, speed, Restart and Step 1 tick inspect the whole action sequence. Space toggles playback and period steps one tick. Exact terminal match appears only after the recorded action has fully reproduced. Replays are held only in tab memory; no upload or score submission exists.

**Existing privileged SQL tooling (no new credentials required):**

```sh
npm run replay:export -- --query RUN_UUID
```

Run the emitted single SELECT in the authorized Supabase SQL editor/admin tooling for the intended project. It reads one consistent statement snapshot without changing records. Save its JSON rows locally, not CSV or a truncated display; then validate and write the private export:

```sh
npm run replay:export -- --snapshot /private/path/query-result.json /private/path/run.fh-replay.json
```

The snapshot must contain exactly one `{ "replay": { ... } }` row (or the bare JSON cell). Missing/truncated data fails. Tool framing must not be copied as JSON. Query results contain private run evidence: do not paste them into public issues or remote viewers.

**Optional direct PostgreSQL command:** install the PostgreSQL `psql` client and use an already-authorized operator connection. Put its libpq service definition and password file outside the repository with permissions 0600. Set `PGSERVICE`, `PGSERVICEFILE` and `PGPASSFILE` in the operator shell; never put credential values in command arguments, code, chat or the viewer.

```sh
npm run replay:export -- --run RUN_UUID /private/path/run.fh-replay.json
```

This command forces certificate/hostname-verified TLS, a repeatable-read/read-only transaction, bounded statement/lock/process timeouts and noninteractive authentication. Configure the provider's trusted root certificate in the service definition if needed; never disable verification. No service-role API key or new grants are used. The destination must be outside the repository and must not exist; output is mode 0600. The SQL-editor path was exercised against actual retained evidence; direct psql transport requires operator credentials/client tools and was not live-tested here.

Credential files and the export parent are checked after resolving symlinks, using path-segment boundaries. Repository children named `..operator` or `..exports` are still inside the repository and are rejected, as are external symlinks pointing back inside.

Current viewer support is the pinned ruleset in `src/ranked-rules.json`, protocol 1 and export schema `fh-admin-replay-1`. Unknown versions fail explicitly; verifier source/URLs from files are never executed. Retain the matching viewer revision for future rulesets. The local safety bounds are 64 MiB JSON, 100,000 accepted chunks and the unchanged 8 MiB checkpoint guard; the SQL query stops aggregate export above its 60 MiB estimated JSON payload allowance. These are local-tool safeguards, not new gameplay-duration caps. Playback may be slower than its nominal speed for large states. Equal-tick controls are ordered, but unrecorded paused/hidden time is skipped and cosmetic timing is approximate.

`node scripts/check-replay-distribution.mjs` checks both built game directories. The ZIP packager runs the same exclusion check before writing; no viewer build or private export belongs in Pages/itch output. Never deploy the local Vite viewer.

## Leaderboard operations

Only project `detgnlgsdehntggaakxn` in `us-east-1` is configured. The organization is Free. A read-only signed-in dashboard snapshot reported by the coordinator on December 2, 2026 shows organization-wide usage for December 1-January 1: database 0.028/0.5 GB, Edge invocations 56/500,000 and egress 0/5 GB. Infrastructure shows disk 0.31/2 GB used, including database 26.9 MB, WAL 128 MB and system 167.6 MB, on Nano. The dashboard reports no exceeded quota and restrictions rather than billed overages on Free.

These are delayed, rounded provider readings, not exact remaining capacity or production costs. The dashboard warns of up to one hour of reporting delay; the displayed invocation count and zero egress do not account for all known probes. Quota review must reserve unreflected recent diagnostic traffic, rounded-display uncertainty and an hour of forecast workload under the chosen admission budget. The earlier 43.26 MB all-direction diagnostic-transfer estimate can be retained as a conservative allowance, not a measured billed-egress value. Preserve the configured database headroom below; do not activate from this snapshot alone.

Apply the versioned migrations in order, never rewrite an applied migration. On a fresh database, register the reviewed ruleset's exact immutable runnable verifier artifact and hash before selecting it for `global-v1` or `acceptance-v1`; the lifecycle migration selects an already-registered ruleset and deliberately does not fabricate one. Keep prior ruleset artifacts while any retained run references them. Preserve the existing diagnostic leaders and their full evidence.

Build the static function without any request-uploaded code:

```sh
node scripts/leaderboard-build.mjs /absolute/session/leaderboard-build
```

Deploy the resulting `index.js` as `leaderboard` through the authorized Supabase tool/CLI. JWT gateway verification is off because the handler implements custom capability authentication; the service-role environment key stays inside Edge. The default build disables `/acceptance/v1`. The public route is `/functions/v1/leaderboard/v1`; browser requests set both `X-Region: us-east-1` and `?forceFunctionRegion=us-east-1`. CORS allows `https://cameronfoxly.github.io` and `https://html-classic.itch.zone`, without cross-site cookies.

The launch configuration was four prepared runs, two active runs and two verifier leases. The forward `run_abandonment_capacity` migration raises **only active slots from two to ten**, preserving four prepared slots, two verifier workers, 120 logical requests/minute and 100,000/month. Its database allocation budget stays 256 MiB with 96 MiB headroom and an 8 MiB reservation per admitted run. At the December 2 16:32 UTC read-only snapshot, 13,473,459 allocated bytes + fourteen 8 MiB reservations + 96 MiB headroom = 231,577,267 bytes, below 268,435,456 by 36,858,189 bytes. The migration rechecks actual allocation and the exact approved controls atomically; it fails rather than raising budgets or resetting counters if the envelope no longer fits. This targets repeated 5-10-run play, not guaranteed capacity under unlimited traffic. Requests rejected before the database still consume invoked-function quota; OPTIONS preflights are not billed.

Deploy this follow-up **server first after bounded review**: apply the forward migration, deploy the rebuilt default acceptance-disabled Edge function, verify its identity/unchanged flags and then publish the matching Pages/client and game-only ZIP. Old clients remain compatible with existing endpoints and statuses; they retain expiry-based cleanup and may still fall back on worker contention. A new client against an old server gets a bounded failed-abandon warning and expiry fallback, not an unsafe alternate credential transport. No ruleset/verification artifact change is required. Do not remove old runs or undo accepted evidence to roll back the client; if needed retain the compatible server and lower the active ceiling for future admission only.

The forward `automatic_service_budgets` migration removes `quota_verified_until`; **normal operation requires no daily operator renewal**. Per-run capability renewal is separate and remains required. Automatic budgets use these conservative defaults:

| Control | Default and units |
| --- | --- |
| Estimated transfer ceiling | 2,500,000,000 bytes per UTC calendar month (decimal 2.5 GB), also the maximum configurable ceiling |
| Starting uncertainty reserve | 250,000,000 bytes each month for diagnostics, reporting delay/rounding and unmetered/platform traffic |
| Replay-work ceiling | 10,000,000 weighted tick units per month; not measured CPU milliseconds |
| Logical-request allowance | 32,768 bytes each; a chunk attempt also pays twice its input-body bytes, including retries/invalid heads |
| Activation reservation | 262,144 fixed overhead bytes + 36,000,000 output bytes; 600 work units |
| New replay lease reservation | 262,144 fixed overhead bytes + twice stored checkpoint JSON bytes + 36,000,000 output bytes |
| New replay work | 600 times (1 + decoded checkpoint bytes rounded up to 262,144-byte blocks), including zero-tick chunks |

These are conservative **application estimates, not provider billing**. They count both checkpoint directions without assuming TOAST or HTTP compression discounts. The 36 MB output hold covers twice the 18 MB stored-JSON ceiling; an outbound RPC guard refuses larger bodies before sending them. A successful fenced commit in the same budget period refunds only unused output allowance (36 MB minus twice actual output JSON bytes), exactly once. Work is never refunded. Lost-success receipt/activation retries pay only the small request allowance, not another replay reservation. Failed, rejected, released, expired or abandoned leases retain the entire output charge. This intentionally trades availability for safety.

Accounting locks the existing controls row before board/run/chunk locks and checks bounded subtraction before increments. Unique lease reservations cannot be settled by a stale worker. The first request of a new UTC month resets usage to the uncertainty reserve plus all charges from the previous hour; outstanding output reservations carry too. Repeating the reset cannot erase charges, and cross-period completion cannot refund the new month. Accounting rows older than one hour are pruned in bounded batches; live leases last only ten seconds. Already-prepaid commits can finish after exhaustion, but later renewal, finish, publication or board reads may be denied. There is no guarantee of whole-run budget continuity.

On final capacity fallback the client says exactly **"Our leaderboard server limit has been reached. Your score for this run will remain local."** Menu and board text separately distinguish busy service from a monthly-budget limit; the monthly logical-request ceiling now uses the same budget-exhausted category as transfer/work limits, while the minute guard stays rate-limited. Only transient verifier contention retries, at most four times with 1/2/4/8-second backoff plus heartbeat scheduling, without dropping or changing the canonical prefix. The unchanged capability deadline/queue bound still applies. An already-local run never becomes ranked halfway through. Authentication/replay errors and ordinary network failures have separate messaging; normal lost-response receipt retries remain intact.

The other half of the provider's nominal 5 GB allocation is deliberately outside this application's 2.5 GB ceiling. The 250 MB reserve exceeds the earlier 43.26 MB diagnostic-transfer estimate, but neither it nor the request counters can bound malicious traffic rejected before accounting, platform overhead, other organization use or reporting uncertainty absolutely. Free-plan restrictions, not these counters, provide the ultimate no-paid-overage boundary. Never enable paid fallback, paid add-ons, a payment/plan change, another service or keepalive. Public kill switches remain independent; do not raise limits just to clear exhaustion.

Preparation lasts 60 seconds; active capabilities slide by 900 seconds, with renewal halfway through. Final publication lasts 600 seconds. There is no fixed total gameplay age, distance or renewal count. `fh-leaderboard-cleanup` runs every minute with a five-second timeout; inspect `cron.job_run_details` for failures. It limits work per pass, rechecks locked rows and never removes visible leaders. Departure starts a fresh per-run review interval, preserving any later deadline.

`POST /runs/:id/abandon` requires only the existing `X-Run-Capability` header and an empty JSON object. It releases prepared/active slots and fences in-flight work, not completed results/leaders. An outstanding verifier still occupies its worker slot until a matching internal completion/release acknowledges departure or the original lease expires; client exit cannot bypass the two-worker cap. It is idempotent and uses the existing logical-request/32,768-byte transfer allowance; there is no work/output refund. Restart/menu waits at most two seconds for cleanup before preparing a replacement. Actual page exit uses best-effort keepalive fetch; failed requests, exhausted budgets, older clients and lost preparation responses still rely on expiry. Paused/hidden/BFCache sessions keep their renewal semantics and are not terminated merely for age or inactivity.

For moderation, use the operator-only `public.fh_leaderboard_remove(run_uuid, reason)` function. It hides the entry, revokes the run and preserves review evidence; neither anonymous callers nor the Edge service role can execute it. To stop new admissions, set only the intended board's `public_admission=false`; to stop all score writes also disable `verification` and `publication`. Do not delete leaders, receipts or ruleset artifacts as a kill switch.

Controlled acceptance requires a separately approved `--acceptance` build. Its two-hour operator capability is saved outside the repository with mode 0600; `scripts/leaderboard-preview.mjs` keeps it server-side in a bounded loopback proxy. Enable only `acceptance-v1`, run the opt-in `tests/leaderboard-browser.spec.ts` with traces/video off, then disable its flags, redeploy the default bundle, stop the proxy and delete temporary credentials. Never copy acceptance names or scores into `global-v1`.

**Public release status:** revision `964bf64` was deployed to Pages and global admission/verification/publication enabled on December 2, 2026 after independent review and native iPhone 17 portrait/landscape Name-entry acceptance. Safari also opened, without an established cause for its earlier connection failure. Diagnostic boards remain disabled. The capacity/lifecycle/copy follow-up is separately frozen for bounded review before live mutation; user approval does not bypass that review. Itch upload is not included. The measured legal state envelope still does not establish support near the retained 8 MiB guard. Recheck the Free plan, immutable rules/runtime, budgets and flags before deployment; no package command or main-branch push is part of private acceptance.

## GitHub Pages

Canonical repository: https://github.com/CameronFoxly/forking-hell

Canonical preview: https://cameronfoxly.github.io/forking-hell/

The repository uses the existing **GitHub Actions** Pages setup. `.github/workflows/pages.yml` runs unit tests, strict TypeScript/build, packages the HTML5 ZIP, then uploads `dist` to Pages on `main` pushes. The workflow also supports manual dispatch. It does not create a second Pages site.

Node 24 and `npm ci` reproduce the locked dependencies. Vite's `base: './'` makes script, style, font and artwork references relative to `index.html`; offline/local-score gameplay requires no backend or CDN. Phaser dominates the roughly 1.59 MB raw JavaScript bundle (about 435 KB compressed).

## Reproducible itch.io ZIP

```sh
npm ci
npm run package
```

Outputs:

- `releases/forking-hell-html5.zip`
- `releases/forking-hell-html5.zip.sha256`

Packaging builds Pages into `dist/` and the game-only itch distribution into `dist-itch/` using Vite's production `itch` mode, not hostname detection. Pages retains its site title, subtitle, toolbar and footer. The itch build removes that markup and layout space entirely; the game fills the embed with black letterboxing, an in-game Pause button, accessible menus and touch controls. Fullscreen is provided by the itch player rather than a second site toolbar.

The ZIP puts `dist-itch/index.html` at its root and includes only that build plus licensing/upload documents. The packager rejects a non-itch entry page. Sorted entries, fixed timestamps and fixed compression settings make repeated packaging of the same build byte-identical. Generated character/hazard atlases are committed; private originals and Python are not build dependencies.

Test the actual extracted ZIP, not only Vite's development server:

```sh
mkdir -p releases/zip-check
unzip -o releases/forking-hell-html5.zip -d releases/zip-check
python3 -m http.server 4174 --directory releases/zip-check
# In a second terminal:
DISTRIBUTION=itch PREVIEW_URL=http://127.0.0.1:4174 npx playwright test tests/production.spec.ts tests/pause-containment.spec.ts
```

GitHub Actions also stores the ZIP as its `forking-hell-html5` downloadable artifact. Build/package files are intentionally ignored by Git; source, generators and the workflow are versioned.

The production smoke checks cover distribution-specific chrome, missing Tune HTML/activation code, relative favicon, gameplay, tutorial and gameplay-only browser-gated music. A sandboxed iframe also checks keyboard/simultaneous-touch input, pause/resume, responsive portrait layout and supported fullscreen transitions against the extracted game. Pause screenshots are compared against the shader's rounded aperture to detect backdrop or focus paint on the bevel. For Pages, run the same checks against a server serving `dist/` without `DISTRIBUTION=itch`. The test harness supplies only the containing page, not any game asset. Run editor/instrumented-renderer tests against `npm run dev`, not the distribution: their fixtures and development-only tuner are intentionally absent from production. The README screenshot is a documentation asset and is not included in the HTML5 archive.

## itch.io upload (requires the user's account)

1. Sign in to itch.io and complete its normal security verification. Do not bypass a login or Cloudflare challenge.
2. Create/edit the **Forking Hell** project as an HTML game. Upload `forking-hell-html5.zip` and select **This file will be played in the browser**.
3. Use a 16:9 embed: **960x540** is recommended, including the CRT cabinet; **1440x810** is a larger integer-scale option. Keep fullscreen available and mobile support enabled. Test the embed and its fullscreen denial path; the game never relies on orientation lock.
4. Add the controls, credits, separate artwork terms and disclosure below. Keep draft/private until the author approves publication and any jam participation.
5. Test asset loading, keyboard focus, simultaneous touch, pause/resume and local storage in the actual iframe after upload.

Preparing this ZIP or deploying Pages does not upload to itch.io and does not submit to Game Off.

## Prototype and AI disclosure

Suggested truthful project text:

> Forking Hell develops a pre-existing git-graph platformer concept and uses character sprites authored before this browser implementation. The browser game was rebuilt around Phaser and TypeScript with a custom reversible environmental simulation, recursive branch mechanics, original hazard art and synthesized sound. GitHub Copilot assisted with implementation, tests, documentation and original generated assets. The supplied character artwork retains its separate rights; GitHub character/trademark rights remain with their owners. Reference imagery and private prototype source are not included.

Game Off 2026 uses **SHIFT** and lists a deadline of **December 1, 2026, 13:37 PST**. Its guidance on development timing and pre-existing ideas needs the author's eligibility decision before any submission. AI-use disclosure does not by itself establish eligibility.

Sources: [HTML5 upload guide](https://itch.io/docs/creators/html5), [Game Off](https://itch.io/jam/game-off-2026), [organizer FAQ](https://itch.io/jam/game-off-2026/topic/7290154/frequently-asked-questions-faq).
