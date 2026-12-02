# Static deployment and HTML5 distribution

## Leaderboard work is not publicly activated

The local source now includes the real recorder, client and score UI. The released Pages and itch builds remain unchanged. The normal Supabase service is deployed with public admission, verification and publication disabled and an empty launch board. No service-role key or operator capability belongs in either static distribution; per-run guest capabilities exist only in browser memory.

Builds verify generated visibility metadata and the canonical ruleset identity. Regeneration is a reviewed source change, not automatic acceptance of a changed verifier. A leaderboard release must coordinate its stored ruleset, client build and both distributions; public activation remains a separate approval gate. See [architecture](ARCHITECTURE.md#guest-leaderboard-lifecycle) and [measured limitations](VALIDATION.md#integrated-leaderboard-private-acceptance).

## Leaderboard operations

Only project `detgnlgsdehntggaakxn` in `us-east-1` is configured. The organization is Free. A read-only signed-in dashboard snapshot reported by the coordinator on December 2, 2026 shows organization-wide usage for December 1-January 1: database 0.028/0.5 GB, Edge invocations 56/500,000 and egress 0/5 GB. Infrastructure shows disk 0.31/2 GB used, including database 26.9 MB, WAL 128 MB and system 167.6 MB, on Nano. The dashboard reports no exceeded quota and restrictions rather than billed overages on Free.

These are delayed, rounded provider readings, not exact remaining capacity or production costs. The dashboard warns of up to one hour of reporting delay; the displayed invocation count and zero egress do not account for all known probes. Quota review must reserve unreflected recent diagnostic traffic, rounded-display uncertainty and an hour of forecast workload under the chosen admission budget. The earlier 43.26 MB all-direction diagnostic-transfer estimate can be retained as a conservative allowance, not a measured billed-egress value. Preserve the configured database headroom below; do not activate from this snapshot alone.

Apply the versioned migrations in order, never rewrite an applied migration. On a fresh database, register the reviewed ruleset's exact immutable runnable verifier artifact and hash before selecting it for `global-v1` or `acceptance-v1`; the lifecycle migration selects an already-registered ruleset and deliberately does not fabricate one. Keep prior ruleset artifacts while any retained run references them. Preserve the existing diagnostic leaders and their full evidence.

Build the static function without any request-uploaded code:

```sh
node scripts/leaderboard-build.mjs /absolute/session/leaderboard-build
```

Deploy the resulting `index.js` as `leaderboard` through the authorized Supabase tool/CLI. JWT gateway verification is off because the handler implements custom capability authentication; the service-role environment key stays inside Edge. The default build disables `/acceptance/v1`. The public route is `/functions/v1/leaderboard/v1`; browser requests set both `X-Region: us-east-1` and `?forceFunctionRegion=us-east-1`. CORS allows `https://cameronfoxly.github.io` and `https://html-classic.itch.zone`, without cross-site cookies.

`leaderboard_private.service_controls` defaults to four prepared runs, two active runs, two verifier leases, 120 logical requests/minute and 100,000/month. Its database allocation budget is 256 MiB with 96 MiB headroom and an 8 MiB reservation per admitted run. These are adjustable operational ceilings, not a duration cap or guaranteed Free capacity. Requests rejected before the database still consume invoked-function quota; OPTIONS preflights are not billed.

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

On exhaustion the client says **"Server limit reached. Try again later. This run stays local."** No specific retry time is promised, and an already-local run never becomes ranked halfway through. Local gameplay and local best continue. Authentication/replay errors and ordinary network failures have separate messaging; normal lost-response retries remain intact.

The other half of the provider's nominal 5 GB allocation is deliberately outside this application's 2.5 GB ceiling. The 250 MB reserve exceeds the earlier 43.26 MB diagnostic-transfer estimate, but neither it nor the request counters can bound malicious traffic rejected before accounting, platform overhead, other organization use or reporting uncertainty absolutely. Free-plan restrictions, not these counters, provide the ultimate no-paid-overage boundary. Never enable paid fallback, paid add-ons, a payment/plan change, another service or keepalive. Public kill switches remain independent; do not raise limits just to clear exhaustion.

Preparation lasts 60 seconds; active capabilities slide by 900 seconds, with renewal halfway through. Final publication lasts 600 seconds. There is no fixed total gameplay age, distance or renewal count. `fh-leaderboard-cleanup` runs every minute with a five-second timeout; inspect `cron.job_run_details` for failures. It limits work per pass, rechecks locked rows and never removes visible leaders. Departure starts a fresh per-run review interval, preserving any later deadline.

For moderation, use the operator-only `public.fh_leaderboard_remove(run_uuid, reason)` function. It hides the entry, revokes the run and preserves review evidence; neither anonymous callers nor the Edge service role can execute it. To stop new admissions, set only the intended board's `public_admission=false`; to stop all score writes also disable `verification` and `publication`. Do not delete leaders, receipts or ruleset artifacts as a kill switch.

Controlled acceptance requires a separately approved `--acceptance` build. Its two-hour operator capability is saved outside the repository with mode 0600; `scripts/leaderboard-preview.mjs` keeps it server-side in a bounded loopback proxy. Enable only `acceptance-v1`, run the opt-in `tests/leaderboard-browser.spec.ts` with traces/video off, then disable its flags, redeploy the default bundle, stop the proxy and delete temporary credentials. Never copy acceptance names or scores into `global-v1`.

**Public release gates:** independent review of the integrated paths and automatic-budget delta, acceptance of the documented conservative capacity envelope and uncertainty, and real mobile soft-keyboard acceptance. A native handset is unavailable in this environment, so that last item remains explicitly untested; another emulator pass is not equivalent. The measured legal state envelope does not establish support near the retained 8 MiB guard. Final Pages/ZIP/itch rollout and activation also require explicit approval; no package command or main-branch push is part of private acceptance.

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
