# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.8.0] - 2026-12-27

security release. thanks to **Alex Pavlunenko**, who reported the rate limit bypass and the unlimited firestore writes privately and with clear steps. the other limits below came out of fixing those two. no user data was exposed, and the hosted app shows no sign of abuse.

**self-hosters, before you upgrade:**

- behind a reverse proxy, set `ADDRESS_HEADER=x-forwarded-for` ([how](https://ats-screener.vercel.app/docs/self-hosting/deployment/#behind-a-reverse-proxy)). without it all visitors now share one rate limit.
- with firebase, deploy `firestore.rules` together with this version. history doesn't save while the two are out of step.

### Security

- **the scan rate limit could be bypassed on self-hosted servers.** it read the client address from `x-forwarded-for`, which any client can set, so a new value per request meant no limit. the address now comes from the server adapter only. vercel replaces that header itself, so the hosted app was not affected.
- **a burst of parallel scans could pass the limit on the hosted app**, because every server instance counts on its own. a firewall rule now also caps each address across instances. a self-hosted server runs as one process and was not affected.
- **one signed-in account could raise the public user counter without end.** each gmail mailbox now counts once, ever, together with a marker that outlives the account, so signing up again or using another spelling of the address doesn't count twice. the rules compare the total before and after the whole request, and only accept a whole number.
- **one account could write scans and log entries without limit.** each save now spends one of 100 a day, checked by the rules in the same request as the scan and its log entry. an account holds five scans, each with a size limit, where it could store any number of up to 1 MB each.
- **an ipv6 user could change address within their own network** and get a fresh rate limit or ldap lockout each time. a whole public `/64` now counts as one client, machines on a private network still count alone.
- **the scan rate limiter remembers a bounded number of addresses**, so a flood of them can't fill the server's memory.

### Changed

- **the user counter only counts new google sign-ups with a gmail address.** other addresses can be created by a script, so they no longer raise it. nothing changes about using them.
- **the ai feedback in saved scans is stored as one json string**, so the rules can measure it. scans saved by earlier versions still open, but going back to an earlier version breaks the history of anyone who scanned since.

### Fixed

- **the open source card title on the about page is centered** like the rest of the card (#81, thanks @gdaffa).

## [0.7.0] - 2026-12-23

efficiency release. the service worker was causing 82% of the hosted app's edge requests, and fixing that led to a pass over every part of the app, each measured against production before and after. rule-based scores are identical, and everything still runs on free tiers. nothing changes for self-hosters beyond the fixes below.

### Changed

- **groq no longer stores scoring requests.** since 2025-10-15 groq keeps inference inputs and outputs for up to 30 days unless zero data retention is on, and the 0.6.0 privacy notice wrongly said it retained nothing by default. inference zdr is now enabled on the hosted app's groq account (batch and fine-tuning untouched), groq still answers the scoring leg, and the notice says what is actually true.
- **geist is served by the app instead of google fonts.** the stylesheet link blocked rendering, so a visitor or self-host that can't reach google saw a blank page. no app page contacts a font host any more (the docs still load geist from jsdelivr), both hosts are out of the csp, and offline visits keep the typeface. the files are the ones google serves to chrome on windows.
- **the first visit downloads about 1,280 KiB instead of 1,600 KiB**, now with the fonts included. the service worker no longer precaches the error page image (it never appears offline), and jspdf's html and svg renderers, which the report never uses, are out of the bundle. the root stylesheet is half its size after dropping the open-props values and keyframes nothing read.
- **vercel's cdn may keep page html for a day.** pages are identical for every visitor outside ldap mode, but each view ran a function and cold starts took 0.6 to 0.7s. browsers still revalidate every time.
- **links to the scanner and history no longer call a server function.** the ldap guard moved from `+page.server.ts` to `+page.ts`, so outside ldap mode a hover or click needs no `__data.json`. in ldap mode it still asks the server whether the session is valid.
- **code loads where it is used.** the resume parser only loads on the scanner, the pdf report builder only on export, and the signed-in state no longer waits for the firestore sdk (about 0.8s sooner on slow connections).
- **hero animations stop once they are scrolled away**, which took about 5% of the main thread for as long as the page was open.
- **rule-based keyword matching is more than twice as fast**, with identical scores.
- **the about page names groq as the fallback provider** and lists only libraries the app uses.
- **the test suite checks behaviour instead of source text.** several tests grepped the file they named and passed with the header or guard removed. it now also pins real scores, the analyze route, pdf parsing and the public user counter, and runs in less than half the time.

### Removed

- **13 ui components, an llm fallback path and a settings store** that nothing imported.

### Security

- **one long unbroken line could block scoring for everyone on an instance.** the email pattern in the redaction step was quadratic, so a single 50,000 character request held the event loop for several seconds. redaction now takes milliseconds on any input.
- **more names are redacted before text reaches an ai provider.** names with accents, credentials, pronouns or details on the same line (`José García`, `Jane Doe, PhD`, `JANE DOE | ENGINEER`) went through as written, and so did `www.` links and part of any email or profile address with an accent in it. a name followed by a title, city or employer can still go through when no address in the resume contains part of it. the privacy notice now also lists what can still get past it.
- **ldap sign-in counted attempts too late.** parallel guesses could get past the five-attempt lockout. an attempt now holds one of the five tries until the directory answers, and an unreachable directory no longer locks anyone out.
- **signing out in ldap mode left the user behind.** cached pages kept their name and email offline, and on plain http the session cookie was never deleted.
- **one account's scans could show up for the next.** a late history response, or an account change in another tab, left the previous user's results on screen. everything is now tied to the account it was loaded for.
- **the static docs pages send the app's main security headers** (framing, sniffing, referrer, permissions). they had only hsts.

### Fixed

- **every pdf upload failed on browsers without the newest javascript built-ins.** pdf.js 6 calls functions such as `Uint8Array.toHex` without a fallback, so chrome 131, for example, ended in `failed to parse PDF: a.toHex is not a function`. the parser now uses pdf.js' legacy build. extracted text and scores are the same.
- **every parsed pdf left a web worker running until the tab closed.**
- **picking an edited resume with the same file name did nothing** in chrome and safari, so a rescan scored the old version.
- **replacing a file while it was still parsing scored the old resume under the new name**, and editing the job description during a scan changed what was scored and saved.
- **results, share badges and pdf reports describe the scan they came from.** mode and date followed the text box and today's date, which was wrong for past scans.
- **saved job descriptions came back empty after a reload**, and saving a new one deleted the others. they are now kept per account (ones a signed-in user saved before this release are not carried over), and saving also works on a self-host over plain http.
- **viewing a past scan cleared the job description** on the scanner.
- **very long resumes and job descriptions never got ai scores.** they are now trimmed to the api limits first.
- **uploading in a tab left open across a deploy showed a raw import error.** it now asks for a refresh.
- **an ai reply without results was cached for a day.** it now falls through to the next provider.
- **a repeated platform name in an ai reply broke the results page.**
- **the landing page threw away its server-rendered html on every load** and rebuilt it, because number-flow renders different markup on the server.
- **the page jumped 35px every time "greenhouse" cycled through the hero**, a layout shift of 0.2.
- **docs search stuck on "no results" while it was still loading**, showed stale results, and lost the keyboard to the page behind it.
- **keyboard and screen reader gaps** in the share dialog, copy buttons, user menu, mobile menu, uploader, login form, error page and the animated tagline. the hero text effects now respect reduced motion.
- **a failed download of the sign-in code disabled sign-in silently.** it now shows an error, and the avatar shows the right initials straight after an email sign-up.
- **web vitals and client error sampling** could not report a normal page load. both now sample 5% of page loads, as documented.
- **self-hosts without a reverse proxy shared one rate limit** between all visitors, and ldap installs with firebase configured lost their scan history.
- **the docs matched neither the engine nor the api in places.** weight tables, quirks, thresholds, error bodies and the docker recipe are corrected, equations fit a phone, and pages show their real last updated date.
- **the service worker reinstalled itself on every page load.** sveltekit registers `src/service-worker.ts` on its own, and the root layout registered it a second time with `type: 'module'`. two registrations of one script with different types replace each other, so each page load installed the worker twice and re-downloaded its entire precache. over 30 days that was 5,002 precache runs for 4,221 page loads from about 1,400 visitors. the layout no longer registers it.
- **the service worker precached the whole docs site for every visitor.** `files` is everything in `static/`, and the docs build is copied into `static/docs`, so 89 of the 149 precached files were docs output: html copies no page requests at those urls, search fragments, the starlight ui. it now precaches the hashed app chunks, the static files the app shell renders, and the pagefind runtime the navbar search opens with. hashed docs assets are cached on first use. together with the reinstall loop this was 82% of the hosted app's edge requests (about 493k of 604k in 30 days). a first visit went from 254 requests to 64 and every later page load from 201 to 2, with the same offline behaviour.
- **signing in with google tripped the report-only csp.** firebase auth loads google's `gapi` from `apis.google.com`, which `script-src` did not allow, so each sign-in posted two violations to `/api/csp-report` (97% of the reports logged in a week). that origin is now allowed when firebase is the auth mode, and still absent from the policy when it is not.

## [0.6.0] - 2026-10-28

audit release. a pass over the commit history, the vercel project and the live services found that production had been scoring on a single provider since mid-august, that resume text was going to google's free tier with the contact block intact while the privacy notice promised otherwise, and that the deployed firestore rules were not the ones in the repo. all three are fixed and verified against the real services, along with a set of smaller gaps. everything still runs on free tiers.

**also breaking for self-hosters: `CEREBRAS_API_KEY` is gone.** the cerebras leg pointed at a model cerebras retired before the leg was added, so it never ran. set `GROQ_API_KEY` for a cross-vendor fallback instead.

**breaking for self-hosters on node 26.** the engines range is now `^22.13.0 || ^24.0.0`. it said `>=24.0.0`, but `@sveltejs/adapter-vercel` 6.3 refuses to build on 26 (`Unsupported Node.js version: v26.11.1. Please use Node 20, 22, or 24`), so 26 never actually worked, and vercel would have moved this project's builds to 26 on its own once it ships it, failing every deploy from then on. node 26 now stops at install with a clear engine error instead.

### Changed

- **firebase is no longer traced into the serverless functions.** firebase only runs in the browser, but its dynamic `import('firebase/...')` calls survive in the ssr build, so vercel's file tracer shipped firebase's node sdk, `@grpc/grpc-js` and protobuf inside every function: 5.3 MB of a 7.3 MB bundle. a build-only vite plugin now resolves `firebase/*` to an empty module on the ssr side. functions drop to 1.4 MB, and the `@grpc/grpc-js` advisory no longer reaches any deployed artifact. every route still server-renders, and in a headless browser the landing page still reads the live user count from firestore and the login page still initializes firebase auth.
- **ignored dependency build scripts are now acknowledged** (`ignoredBuiltDependencies`: `@firebase/util`, `core-js`, and `esbuild` in docs) instead of being flagged as forgotten. behaviour is unchanged, those scripts never ran. a fresh install no longer warns; vercel's restored `node_modules` cache keeps the old record and repeats the warning until an install re-links.

### Removed

- **the dead playwright setup.** `playwright.config.ts` pointed at a `tests/e2e/` that has not existed since the e2e job was dropped in 608632e, so `@playwright/test` and `pnpm test:e2e` did nothing. the readme, contributing guide and about page claimed e2e coverage that wasn't there, and the readme called the api "edge functions" where it runs on node functions on fluid compute; all corrected.
- **the cerebras provider and `CEREBRAS_API_KEY`.** the model it targeted no longer exists. a cerebras leg can come back once one is verified against the real api with a real key.

### Security

- **resume contact details no longer reach the ai providers.** scoring runs on gemini's unpaid tier, whose terms let google use inputs to improve its products, allow human review, and ask callers not to send personal information to it. the raw resume text went there as-is, contact block and references included. the server now replaces names, emails, phone numbers (north american and `+` international) and linkedin, github and website links with typed placeholders before the prompt is built, and the prompt tells the model each placeholder stands for a valid value. verified by capturing the exact request bodies the route sent upstream for a resume with full contact details (none of them present), and across five real scans the model never echoed a placeholder or reported contact info as missing. dates, metrics, versions (`C++17`) and location are untouched.
- **the privacy notice now says what actually happens.** it claimed "we choose providers whose terms permit transient processing without long-term retention", which google's free tier does not. it now names the providers, states google's free-tier terms plainly, explains the redaction, points at the local-model self-host path, and discloses the `scan_logs` collection (account id, email, display name, file name, mode, scores), which it never mentioned.
- **the firestore rules in production were not the ones in the repo, and they let any signed-in user rewrite the landing page counter.** the live ruleset (released by hand on 2026-02-23) had a `stats` block missing from `firestore.rules`, with `allow update: if request.auth != null`. since anyone can register with email and password, anyone could set the public user count to any value or attach arbitrary fields to it. `scan_logs` and `users/{uid}/scans` also accepted any field, any size and, for logs, a forged `uid` or `email`. the rules now validate every write the client makes (field allowlists, types, string and list bounds, `uid` and `email` bound to the auth token, `createdAt` bound to server time), the counter only moves by exactly one, and scans can no longer be overwritten. 32 emulator cases cover every real client write plus the abuse paths; against the old live rules 14 of them got through. verified live afterwards with a throwaway account, which was then deleted.
- **`firebase deploy` from the repo targeted a database that does not exist.** `firebase.json` had no `database`, so it deployed to `(default)`, while the app uses the named database `default`. it now targets `default`, and the self-hosting docs give the deploy command and the catch: `--only firestore:rules` matches nothing with a per-database config yet still prints "Deploy complete".
- **the admin stats endpoint compared its token with `!==`.** a plain string compare leaks how many leading bytes matched, and the length pre-check leaked the token length. both sides are now sha-256 hashed and compared with `timingSafeEqual`. production never sets `ADMIN_TOKEN`, so the route there was already a fail-closed 503.
- **an unauthenticated csp report could pin megabytes in memory.** the dedupe key was built from the full `violated-directive` and `blocked-uri`, and kept for the 5-minute window, so ~500 multi-megabyte reports could sit in one instance alongside live scans. the key is now clipped to 300 characters.
- **signing out left the previous user's resume and results in the tab.** on a shared machine, the next person to sign in landed on the last user's dashboard, with their parsed resume still in memory. sign-out now clears scores, history and the parsed resume before signing out.

### Fixed

- **production scoring had no working fallback since 2026-08-16.** groq retired `llama-3.3-70b-versatile` that day and every fallback call has 404'd since (`The model llama-3.3-70b-versatile does not exist`). the cerebras leg added in 0.5.1 to replace it never ran: no `CEREBRAS_API_KEY` was ever set, and cerebras had already deprecated `llama-3.3-70b` on 2026-02-16, so it would have 404'd too. in the one day of production logs retained, 3 of 50 scans (6%) hit a gemini `503 high demand`, timeout or unparseable reply and fell straight to a 503. the chain is now `gemini-3.5-flash-lite` → groq `openai/gpt-oss-120b` → `gemini-3.1-flash-lite`, each leg verified end to end through the real route handler with the earlier legs forced to fail. gpt-oss needs `reasoning_effort: low` and `max_tokens` 4096, since its reasoning tokens count against the budget and at 3072 the json was cut off after two platforms. groq's free tier admits it about three times in four (it sometimes estimates the request over its 8k tpm and refuses in under 100ms), so groq sits in the middle as the cross-vendor leg and gemini 3.1 is the dependable last one. timeouts are 25 + 12 + 20 = 57s, inside the unchanged 60s `maxDuration` and 65s client timeout.
- **the "one model per vendor" rule rested on a wrong premise.** gemini free-tier quotas are counted per project per model (google's own 429s carry the quota id `GenerateRequestsPerDayPerProjectPerModel-FreeTier`), so a second flash lite model is a second daily pool, not a duplicate of the first.
- **`/api/analyze` returned 500 instead of 400 on malformed bodies.** a json `null` body or a non-string `resumeText` / `jobDescription` threw on `.trim()` / `.length`. they now get a 400 before any provider is called.
- **score deltas between scans dropped a platform whenever the model renamed it.** the llm sometimes answers `SAP SuccessFactors` or `Oracle Taleo` instead of the requested label, and the scan comparison and journey stats key on that name, so the platform silently vanished from "you went from X to Y". names are now canonicalized when the response is normalized, and on both sides of the comparison so history saved before this still lines up.
- **provider timeouts now cover the response body, not just the headers.** the abort timer was cleared as soon as headers arrived, so a stalled body read could outlive the leg's budget. each call now uses one `AbortSignal.timeout` for the whole request.
- **error and web-vitals reporting sampled 100% of clients, not the documented 5%.** `parseSampleRate` returns 1 for an unset variable, so `parseSampleRate(x) || 0.05` stayed at 1, and an explicit `0` (falsy) silently became 5%. the default is now a parameter, so unset means 5% and `0` means off.
- **ldap sessions looped back to `/login` when `SESSION_SECRET` had trailing whitespace.** login signed with the trimmed secret, the hook verified with the raw one, so every session failed verification right after a successful login. common with docker secret files. the hook now trims the same way.

- **`/favicon.ico` 404'd about 14 times a day.** only an svg favicon existed, and rss readers, crawlers and older clients ask for `/favicon.ico` regardless of the `<link rel="icon">`. each miss invoked the function to render a 404 page and logged at error level. there is now a real 16/32/48 px ico generated from `favicon.svg`, served straight from the cdn.

## [0.5.1] - 2026-08-02

### Fixed

- **the `/releases.xml` rss feed served zero items in production.** the endpoint read `CHANGELOG.md` with `readFileSync(join(process.cwd(), ...))` at request time, wrapped in a `catch` that fell back to an empty string. that works locally, where `process.cwd()` is the repo root, but on vercel the changelog is never traced into the function bundle because `@vercel/nft` cannot statically resolve a `process.cwd()` path, so every request silently produced a valid but empty feed. the changelog is now inlined at build time via a vite `?raw` import, which puts it in the serverless bundle and removes the runtime filesystem read entirely. present since the feed was introduced in 0.3.0, and invisible because the failure path was a silent fallback rather than an error.
- **the same feed served one origin's links to every host.** `buildFeed` memoised the whole generated xml in a single module-level variable while embedding the request origin in both the channel `<link>` and the atom self-link, so whichever hostname happened to warm a serverless instance won for every subsequent request on it. a single deployment answers on both the project domain and its generated deployment url, so the canonical feed could end up advertising the deployment url to feed readers. only those two links actually depend on origin, so the memo now covers just the origin-independent work (parsing the changelog and rendering the `<item>` blocks) and the small wrapper is interpolated per request. that keeps the expensive part cached without holding a feed per hostname, and preserves the deliberate dynamic-origin behaviour `sitemap.xml`, `robots.txt` and `llms.txt` also rely on. `releases.xml` was the only endpoint holding module-level state, so the others were never affected.

## [0.5.0] - 2026-08-02

maintenance cycle. the dependency tree had drifted far enough to carry 137 advisories across the two manifests, dependabot had never been configured and its alerts were switched off, and there was no code scanning at all. this brings the tree current and adds the automation so it cannot drift back. no user-facing behaviour changes: the scoring engine, parsers, ATS profiles and UI are untouched.

**breaking for self-hosters.** the node floor moves from `>=20.0.0` to `^22.13.0 || >=24.0.0`. node 20 [reached end-of-life on 2026-04-30](https://github.com/nodejs/release#end-of-life-releases) and vercel already builds this project on node 24, so ci was the only thing still pinned to 20. because `.npmrc` sets `engine-strict=true`, installing on node 20 now fails immediately at install rather than halfway through a build. `.nvmrc` moves to 24, and the self-hosting docs and dockerfile follow.

### Removed

- **`@selemondev/svelte-marquee`**, a production dependency that was never imported anywhere in the repo. `LogoMarquee.svelte` is a hand-written css marquee with no imports, and the package appeared exactly once: the line in `package.json` declaring it. it was pulling `tailwindcss` 4 and `@tailwindcss/vite` into a codebase that deliberately uses css custom properties and no tailwind, plus `shiki-block-svelte`, a syntax highlighter, which was the sole source of all 17 dompurify advisories in the tree.

### Security

- **the gemini api key no longer travels in the request url.** `src/routes/api/analyze/providers.ts` passed `GEMINI_API_KEY` as a `?key=` query parameter, which puts the secret in the request line and therefore into vercel function logs and any intermediary proxy log. it now goes in the `x-goog-api-key` header, matching how the groq provider already used `Authorization`. verified against the live api on the real production model `gemini-3.5-flash-lite`, and end-to-end through `POST /api/analyze`, before and after.
- **dependabot alerts, security updates and private vulnerability reporting enabled**, plus a `.github/dependabot.yml` tailored to this repo. updates are grouped rather than per-package, because ungrouped the root manifest alone would open roughly 25 pull requests a month: `toolchain` moves every dev dependency together (they are peer-locked to each other, so `vite-plugin-svelte` 7 without `vite` 8 simply fails to install), `runtime` groups production dependencies up to minor while majors land solo for individual review, and the docs manifest moves astro and starlight together because starlight peers on an exact astro major. a 7-day cooldown (21 for majors) means a compromised release has time to be yanked before it is ever adopted.
- **codeql code scanning** on push, pull request and a weekly schedule, using the `extended` query suite and covering the `actions` language so workflow script injection is in scope.
- **`dependency-review` on pull requests** at `fail-on-severity: high`, so the cleanup cannot silently regress, dependabot's own pull requests included. both workflows also gained least-privilege `permissions` blocks and concurrency groups, and `pnpm/action-setup` is now sha-pinned since a mutable tag on a third-party action can be repointed at new code.
- **advisory count: 101 to 2 on the root manifest, 36 to 0 on docs.** almost all of it came from refreshing a stale lockfile within version ranges that were already declared, not from overrides; the single override added is `rollup@<4.59.0`, build-time only. the two remaining root findings are dismissed on the security tab with reasoning rather than left open: `sharp` (high) is an optional dependency of `@vercel/og`, whose libvips cves are image-decode bugs, and `/api/og` accepts four clamped integers and renders a satori tree without ever decoding an untrusted image; `cookie` (low) is pinned by `@sveltejs/kit` at `^0.6.0`, and kit sets the cookie names itself so the out-of-bounds character issue is unreachable from user input.

### Changed

- **build toolchain majors**: vite 6 to 8 (now rolldown-backed), vitest 3 to 4, eslint 9 to 10, `@sveltejs/vite-plugin-svelte` 5 to 7, `eslint-plugin-svelte` 2 to 3, jsdom 25 to 29, `prettier-plugin-svelte` 3 to 4, typescript 5 to 6, plus every in-range minor across the tree.
- **`pdfjs-dist` 4 to 6.** this is the core resume-parsing path with no security driver behind the bump, so it was verified rather than assumed: the exact api surface the parser uses (`getDocument`, `getTextContent`, `getOperatorList`, `OPS.paintImage*`, `page.objs.get`, `TextItem`) was diffed across both versions against a two-page fixture with right-aligned columns and a four-column skills row, producing byte-identical line reconstruction. the emitted worker chunk and its hashed reference were also checked, since a broken worker url fails at runtime in the browser with no build error.
- **docs**: astro 5 to 7, starlight 0.37 to 0.41, sharp 0.34 to 0.35. no config migration was required.
- **ci** runs a `[22, 24]` node matrix instead of a single node 20 leg, covering the engines floor and the version vercel actually builds on.
- **`build:docs` installs with `--frozen-lockfile`.** it previously ran a plain `pnpm install`, so the docs lockfile could drift silently during a production build.
- **`svelte/require-each-key` and `svelte/no-navigation-without-resolve` are warnings, not errors.** both are new in `eslint-plugin-svelte` 3 and account for 76 of the 85 errors the upgrade surfaced. most sites are static lists like `{#each [0,1]}` where a key is ceremony, but a handful genuinely change dom reuse, so migrating them belongs in its own reviewable change rather than buried in a dependency bump.
- **held deliberately**: typescript above 6.1 (typescript-eslint peers cap at `<6.1.0`), jsdom 30 (requires node `^24.15.0` while vercel builds on 24.13.x), `@types/node` majors (should track the deployed runtime, not npm latest, or the types describe apis that do not exist at runtime), and pnpm 11 (a package-manager major does not belong in a dependency refresh). each is encoded as a dependabot ignore rule so they are not re-proposed.

### Fixed

- **clean-checkout builds no longer fail on a missing tsconfig.** the root `tsconfig.json` extends the sveltekit-generated `./.svelte-kit/tsconfig.json`, and astro 7 (via vite 8) walks up out of `docs/` and reads it while loading its own config. because `build:docs` ran before anything generated that file, a fresh checkout died with `Tsconfig not found`. astro 5 never walked up, so the upgrade exposed a latent landmine rather than causing one. a `prepare` script now runs `svelte-kit sync` after install, and `build` syncs explicitly so the production path does not depend on install lifecycle behaviour.
- **`.nvmrc` pointed at node 20** while `engines` required 22 or 24. combined with `engine-strict=true` that made `nvm use && pnpm install` fail outright with `ERR_PNPM_UNSUPPORTED_ENGINE` for anyone setting the repo up fresh.
- **five rune store modules were not being linted at all.** `eslint-plugin-svelte` 3 needs `.svelte.ts` and `.svelte.js` routed through the svelte parser; without that entry in `eslint.config.js` it silently fell back to espree and emitted parse errors instead of lint results for `auth.svelte.ts`, `jd-library.svelte.ts`, `resume.svelte.ts`, `scores.svelte.ts` and `settings.svelte.ts`.
- **cross-test mock leakage.** vitest 4 narrowed `restoreAllMocks()` to spies created with `vi.spyOn`, so `vi.fn()` call history stopped being reset between tests and a logger assertion began counting 2 invocations instead of 1. fixed with `clearMocks: true` in the vitest config rather than per-file, since all 46 test files shared the latent assumption.

### Tests

- 468 passing, unchanged in count. this cycle adds no new suites; the vitest 4 isolation fix above repairs a real cross-test dependency that the old `restoreAllMocks` semantics had been masking, and the full gate was run on both node 22 and node 24.

## [0.4.0] - 2026-06-02

self-host authentication cycle: active directory / ldap sign-in (closes [#16](https://github.com/sunnypatell/ats-screener/issues/16)) and a true firebase-free self-host (closes [#13](https://github.com/sunnypatell/ats-screener/issues/13)). purely additive: the hosted firebase deployment is byte-identical, and the anonymous self-host path is unchanged.

### Added

- **Active Directory (LDAP) authentication as a third self-host mode.** set `LDAP_URL` (plus a read-only service-account bind and `SESSION_SECRET`) and the app authenticates users against an on-premise AD domain: users sign in with their AD username and password, the scanner and `/api/analyze` sit behind that login, and scan history is kept in `localStorage` namespaced per user. designed for self-hosters running inside their own network (a domain-joined host or any LAN box that can reach a domain controller), which is exactly where the directory is reachable. accepts UPN (`user@domain`), down-level (`DOMAIN\user`), and bare `sAMAccountName` logon formats; supports an optional group allow-list with nested-group membership; LDAPS with internal-CA trust; and maps AD account-state errors (disabled, locked, expired, must-change-password) to friendly messages while collapsing "no such user" and "bad password" into one message so the form can't enumerate accounts. the Active Directory UI only renders when `LDAP_URL` is set, so it is invisible on the public deployment. new docs page at `/docs/self-hosting/active-directory`.
- **Three mutually-exclusive auth modes, resolved server-side** (`resolveAuthMode`): `ldap` (when `LDAP_URL` is set) > `firebase` (when `PUBLIC_FIREBASE_PROJECT_ID` is set) > `none` (anonymous). the mode plus the validated user are surfaced to the client via a new root `+layout.server.ts`, and the auth store generalizes to all three while keeping the firebase code path identical.
- **Stateless signed session cookie** for ldap mode, signed and verified with the Web Crypto API (HMAC-SHA256) so `hooks.server.ts` stays free of node built-ins. there is no server-side session store: the signed cookie is the session, so it survives restarts and works across instances. rotating `SESSION_SECRET` invalidates every session.
- **Pluggable server auth-provider abstraction** (`ServerAuthProvider`, mirroring the `buildProviders()` LLM pattern) so OIDC / SAML can be added later without touching the ldap path. the `ldapts` client is an `optionalDependency`, dynamically imported only on the login route, so it never reaches the client/edge bundles and forks that don't set `LDAP_URL` never load it.
- **Per-IP failed-login lockout** for the ldap sign-in action, mirroring the analyze rate-limiter (in-memory, per-instance), plus reliance on SvelteKit's built-in form-action origin check for CSRF.
- **Reorganized self-hosting docs** with a dedicated [Authentication](/docs/self-hosting/authentication) page (anonymous vs firebase vs active directory, with precedence and trade-offs), a README self-hosting matrix, and a `.env.example` "Authentication" group.

### Fixed

- **No-firebase self-host is now genuinely firebase-free (closes [#13](https://github.com/sunnypatell/ats-screener/issues/13)).** the Content-Security-Policy is mode-aware: the firebase / google-auth origins (`*.googleapis.com`, `*.firebaseio.com`, `*.firebaseapp.com`, `accounts.google.com`) appear in `connect-src` / `frame-src` only when firebase is the active auth mode, so a docker / on-prem self-host without firebase no longer serves a CSP that references firebase or reports firebase-related violations. the firebase-auth `dns-prefetch` hints also moved out of `app.html` (where they fired for every visitor) into a firebase-mode-only block in the root layout, so a no-firebase install never resolves google / firebase DNS. the hosted firebase deployment keeps both the firebase CSP origins and the dns-prefetch hints.

### Tests

- 381 -> 464 (+83). new suites under `tests/unit/server/`: `auth/config` (mode precedence, trim semantics, fail-closed validation, defaults), `auth/normalize` (all three logon formats, RFC 4515 filter escaping / injection, nested-group filter), `auth/errors` (AD sub-code mapping incl. 525/52e collapsing to one message), `auth/session` (sign/verify round-trip, tamper / expiry / wrong-secret rejection), `auth/login-rate-limit` (lockout + window expiry), `auth/provider` (factory inert vs configured), and `csp` (firebase origins present in firebase mode, absent in self-host mode). plus `tests/unit/stores/scores-ldap-history-namespacing.test.ts` (per-user history keys, anonymous legacy key untouched) and updated `lcp-readiness` guards for the relocated dns-prefetch hints.

## [0.3.2] - 2026-05-29

self-hosting cycle. two distinct closes to two BloodyIron issues, both purely additive (hosted production behaviour is byte-identical).

### Added

- **`OLLAMA_API_KEY` env var** (closes [#7](https://github.com/sunnypatell/ats-screener/issues/7) follow-up). optional bearer token sent as `Authorization: Bearer {key}` on every Ollama request, so self-hosters running the daemon behind a reverse-proxy or a hosted Ollama-compatible endpoint (OpenWebUI, LiteLLM, OpenRouter's Ollama-compatible routes, Cloudflare-tunnel + service token) can authenticate. vanilla local `ollama serve` setups leave the var unset and the request shape stays identical: no header, no behaviour change. empty or whitespace-only values are treated as not set so a stray `OLLAMA_API_KEY=` line in `.env` does not produce a malformed `Authorization: Bearer ` header that the proxy would reject. self-hosting docs at `/docs/self-hosting/configuration` cover when you'd need it. 11 new unit tests cover the with-key / without-key / empty-key / whitespace-key paths plus env passthrough.
- **firebase-optional self-host mode** (closes [#13](https://github.com/sunnypatell/ats-screener/issues/13)). leave every `PUBLIC_FIREBASE_*` env var unset and the app detects it at startup via a non-empty `PUBLIC_FIREBASE_PROJECT_ID` check, then switches the entire app to a fully local mode: the scanner unlocks for anonymous use, scan history persists to `localStorage` (capped at 5 newest-first, same shape as the firestore documents), the Sign In button and user menu are hidden, `/login` redirects away, the Hero's "Users Served" counter is omitted (it has nothing to read), and the Firebase SDK is never imported. previously this configuration would hang the scanner indefinitely on the loading spinner because the auth listener would silently fail on missing config. hosted production is unchanged: if `PUBLIC_FIREBASE_PROJECT_ID` is set, every code path runs exactly as before. new "Running without Firebase" section in the self-hosting docs walks through the trade-offs (single-device-only history, no password reset, no sign-out, the Saved JDs feature still works because it's already localStorage).
- **`scoresStore.history` localStorage backend** under `ats_local_scan_history_v1`. mirrors the firestore behaviour for self-host: save prepends and caps at 5, load returns up to 5 newest-first, clear wipes both in-memory and the bucket. localStorage failures (quota exceeded, incognito sandbox) degrade to in-memory-only with a single warn log; the scan flow never breaks.
- **`firebaseConfigured` boolean** exported from `$lib/firebase`. single source of truth for the "is firebase available?" check, consumed by `authStore`, `scoresStore`, Hero, and downstream UI. `getFirebase()` now rejects with a clear typed error if called when not configured, so any future caller that forgets the guard gets an obvious failure instead of a confusing one.

### Fixed

- **Scanner page no longer hangs on the loading spinner when firebase is unconfigured**. previously `setupAuthListener` would await `getFirebase()`, which would throw inside the firebase SDK on missing config; the unhandled rejection left `authStore.loading = true` forever and the scanner showed "Loading..." with no way out. now the constructor short-circuits on `!firebaseConfigured` and flips loading to false immediately, and the listener path is wrapped in try/catch with a logged error so a SDK-side failure on hosted firebase doesn't hang either.

### Tests

- 354 -> 381 (+27 across the two fixes). new: `tests/unit/api/providers.test.ts` block of 11 ollama auth cases (with-key / without-key / empty / whitespace / coexistence with `Content-Type` / byte-identical URL+body across key states / `buildProviders` passthrough both directions / `OLLAMA_API_KEY` alone produces no provider). new: `tests/unit/lib/firebase-configured.test.ts` (7 cases covering present / missing / empty / whitespace-only project id, and the typed error message shape from `getFirebase`). new: `tests/unit/stores/scores-local-history.test.ts` (9 cases covering empty start, seeded read, save + cap, FIFO eviction, clear, persistence across instance recreation, no-network assertion, JD snippet truncation, unique ids).

## [0.3.1] - 2026-05-04

### Added

- **ollama support for self-hosters** (#7). new `OLLAMA_BASE_URL` (and optional `OLLAMA_MODEL`, defaulting to `llama3.2`) env vars opt the local ollama daemon into the provider chain. when set, ollama is tried first; a fork running purely on local models needs no cloud keys. hosted instances stay unchanged: leave the new vars unset and the chain remains `[gemma, groq]` with identical request shape and 90s/30s timeouts. self-hosting docs at `/docs/self-hosting/configuration` walk through the install + .env setup.
- **provider chain extracted** to `src/routes/api/analyze/providers.ts` so composition is unit-testable in isolation. 18 new tests cover the cloud-only / ollama-only / all-three permutations, request shape (`POST {base}/api/chat`, `format: "json"`, trailing-slash forgiveness), response extraction, and per-provider timeouts.

### Fixed

- **`extractText` null-safety** across all three providers (google, groq, ollama). a malformed upstream response that decoded to `null` would throw `TypeError: Cannot read properties of null` before optional chaining could save it. all three now guard with `if (!data || typeof data !== 'object') return ''` so a misbehaving provider falls through to the next cleanly.

### Changed

- `LLMProvider.apiKeyName` renamed to `configKey` (ollama uses a base URL, not an API key). pure rename, no behavior change.
- `PROVIDER_TIMEOUTS_MS` parallel array removed; `timeoutMs` now lives on each `LLMProvider` so dynamic chain composition can carry per-provider deadlines without index juggling. values preserved: 90s gemma, 30s groq, 240s ollama.

## [0.3.0] - 2026-04-26

A wide pass across security, performance, accessibility, observability, and UX. The scoring engine and ATS profiles are unchanged. The differences a returning user will notice: a dotted paste-and-scan field next to the uploader, a JD library that saves job descriptions locally, a service worker that keeps the shell available offline, a themed 404 with a thinking bitmoji, and a faster, denser dashboard on phones. Everything else is behind-the-scenes hardening that makes the app cheaper to run, safer to use, and easier to crawl.

### Added

- **Paste-and-scan flow**: a textarea below the file uploader accepts resume text directly. New `parseResumeText` parser entry runs the same downstream extraction (sections, contact, experience, education, skills) as the file path, so scoring is identical whether you upload a PDF, a DOCX, or paste raw text.
- **JD Library**: a new `$lib/stores/jd-library.svelte.ts` store keeps up to ten job descriptions in `localStorage`. The "Saved JDs" pill on the JD textarea opens a dropdown of past entries with relative timestamps and a delete control, so applying to similar roles no longer means re-pasting the same JD. localStorage failures (incognito, sandboxed iframes) fall back to in-memory and warn once per session.
- **Service worker offline shell**: `src/service-worker.ts` precaches the build assets, takes over via `skipWaiting()` plus `clients.claim()`, uses cache-first for hashed assets, network-first for routes, and skips `/api/*` and cross-origin requests entirely so user-specific scoring is never cached. Registered from `+layout.svelte` only in production. Eight structural unit tests lock the invariants.
- **Themed 404**: `+error.svelte` now branches on `page.status === 404` and renders giant Geist Mono glitch numerals with a chromatic-aberration animation, mouse-parallax cyan/purple/blue orbs, four suggested-navigation chips, and a thinking bitmoji parked in the bottom-right with a slow bob. All motion is disabled under `prefers-reduced-motion`. Other statuses (429, 500) keep the existing professional card.
- **Privacy notice**: lives at `/docs/legal/privacy/` (Starlight). Plain-language coverage of what is collected (account info, capped scan history), what is not (raw resume text, full job description, file binaries), how scoring requests flow through the serverless function, third-party providers, retention, and practical rights regardless of jurisdiction. Includes a per-statute reading on whether PIPEDA, CCPA, and GDPR formally apply to a non-commercial student portfolio project that accepts voluntary donations.
- **Structured logger module**: `$lib/log.ts` exports `log(level, event, fields?)` plus `logger.{debug, info, warn, error}` shortcuts. Server emits NDJSON for Vercel log search; browser passes structured records to console for devtools-friendly expansion. Info and debug calls are silenced on non-localhost browsers in production. Every `console.warn` and `console.error` in `src/` was migrated to this module so log shape is consistent across the app.
- **Highest-impact fixes band on the dashboard**: a band between the summary card and the toolbar surfaces the top three structured suggestions across every ATS profile, ranked by impact (critical, high, medium, low) and deduplicated by summary text. Backed by `pickQuickWins` in `$engine/scorer/quick-wins`.
- **`/llms.txt`** at the site root so adopting AI crawlers (Anthropic, OpenAI, Perplexity) ingest a curated link list rather than scraping the full site.
- **`/.well-known/security.txt`** per RFC 9116, listing Contact, Expires, Canonical, and Policy fields for responsible disclosure.
- **PWA manifest** at `/manifest.webmanifest` with start_url, display, theme color, plus 192 and 512 PNG icons sized for the install prompt.
- **RSS 2.0 feed** at `/releases.xml` parsed from `CHANGELOG.md`, with ETag round-trip and CDN caching.
- **`/api/version`** endpoint returning `{ version, commit, branch, env }` for ops.
- **`/api/log-error`** sampled client-error reporter (5 percent default rate, env-tunable) with a 60-per-minute rolling cap and `keepalive: true` POST so reports survive page navigation.
- **`/api/vitals`** sampled web-vitals collector (LCP and CLS) using native `PerformanceObserver` and `navigator.sendBeacon`. No new dependency.
- **`/api/admin/rate-limit-stats`** token-gated counters (503 fail-closed when no `ADMIN_TOKEN` is configured).
- **`/healthz`** enriched with version, commit, env so deploys can be verified without the dashboard.
- **noscript fallback** with key links so JS-disabled visitors and bots see meaningful content.
- **Skip-to-content link** in the root layout.
- **ARIA live region** on the scanner announcing scan state to screen readers.
- **aria-current=page** on Navbar links.
- **og:image:alt + twitter:image:alt** for social-share accessibility, plus iOS PWA polish meta tags (apple-mobile-web-app-capable, status-bar-style, application-name).
- **`color-scheme=dark`** and **`format-detection=telephone=no`** so native form controls render in dark mode and mobile browsers stop auto-linking numeric strings as phone numbers.
- **Native Web Share + Copy Link** buttons on `/share`.
- **humans.txt** colophon at site root.
- **Person schema JSON-LD** on `/about` for entity recognition.
- **Sample JD button** in the JD textarea so a curious user can demo targeted scoring without writing a JD from scratch.

### Changed

- **Sign-in is now required for every scan, no exceptions.** A short-lived anonymous-trial path that briefly shipped during this cycle was reverted: the scanner page renders the auth gate the moment it sees an unauthenticated session, no localStorage flag, no free single scan. Documentation, FAQ, and changelog references to the trial were swept out so the policy reads consistently across the app.
- **WCAG 2.2 AA contrast guard**: a new test in `tests/unit/a11y/contrast.test.ts` parses every text-on-bg color token from `tokens.css` and asserts at least a 4.5:1 ratio for body text (3:1 for large or UI text). Lifted `--text-tertiary` alpha from 0.4 to 0.5 (3.78:1 to 5.36:1), replaced two semi-transparent reds and greens with solid tokens (3.02:1 to 5.21:1, 4.63:1 to 7.73:1), and swapped a hardcoded LinkedIn blue on a tinted background for `--accent-blue` (3.10:1 to 4.79:1).
- **Mobile UX pass on the scanner**: file picker accepts MIME types alongside extensions for reliable iOS Safari behavior, safe-area inset on the scanner bottom padding for notched iPhones, every action button raised to a 44x44 touch target (WCAG 2.5.5), Navbar hamburger raised to 44x44, dashboard toolbar wraps and stretches to full width on narrow screens, share badge dialog uses dynamic viewport height plus iOS momentum scrolling, search modal results use momentum scrolling.
- **CWV preload**: Google Fonts stylesheet preloaded with `as="style"` so `@font-face` rules arrive before the first paint, the `dns-prefetch` versus `preconnect` decision for Firebase auth and font hosts is documented inline in `app.html`, every `<img>` in component code now has explicit width and height plus `loading="lazy"` and `decoding="async"` where appropriate, and a new test in `tests/unit/perf/lcp-readiness.test.ts` locks the invariants.
- **Security headers**: HSTS extended to `max-age=63072000; includeSubDomains; preload` (2 year preload-list minimum, gated to https only so localhost is never poisoned), `Cross-Origin-Opener-Policy: same-origin-allow-popups` (preserves Firebase popup auth while isolating the browsing context), `Cross-Origin-Resource-Policy: same-origin` globally with a `cross-origin` exception on `/api/og` (LinkedIn, Twitter, Slack still scrape share previews), `X-DNS-Prefetch-Control: on`, `X-Permitted-Cross-Domain-Policies: none`. Thirteen header regression tests in `tests/unit/security/headers.test.ts` lock the values.
- **Permissions-Policy** extended with `interest-cohort=()` and `browsing-topics=()` to opt out of FLoC and the Topics API.
- **Sitemap and robots.txt**: main sitemap grew from 3 to 9 entries (now includes key docs landings); robots.txt references both the main sitemap and the docs sitemap-index.
- **Lazy-loaded resume parser**: pdfjs and mammoth ship in separate chunks, so a PDF-only user no longer loads mammoth and vice versa. The prior 880KB combined parser chunk is gone.
- **CDN caching** on `/sitemap.xml`, `/robots.txt`, `/llms.txt`, `/releases.xml`, `/api/og`, and `/privacy`. All static-ish endpoints serve from edge cache with stale-while-revalidate.
- **`/api/og` function-level memo** in addition to the CDN cache, so a cache-bypass header from a misconfigured client does not re-render the same image.
- **og-image.png** recompressed from 640KB to 247KB via sharp palette mode (61 percent smaller, identical visual).
- **apple-touch-icon.png** recompressed from 4.8KB to 2.8KB.
- **Auto-noindex preview deploys**: any `*.vercel.app` host that is not the production hostname now emits `meta robots="noindex, nofollow"` automatically.
- **`@vercel/og`** runtime moved off the deprecated `runtime: 'edge'` config to default node.
- **Highest-impact fixes** is the user-visible heading on the dashboard suggestions band (was "Quick Wins"). Internal symbols and CSS classes are unchanged.
- **Cmd+K hint**: Navbar and SearchModal now render `command + K` on macOS and `Ctrl + K` elsewhere, with spaces around the plus on both for legibility.
- **Footer cleanup**: the version badge linking to GitHub CHANGELOG and the standalone Changelog resource link were both removed (one source of truth on GitHub).
- **Public-roadmap docs page** removed entirely. The roadmap is iteration-shaped; a docs page on top of it became governance debt.
- **About FAQ and FAQPage JSON-LD** removed in favor of pointing curious users at `/docs`.
- **PR template** rewritten as a clean four-section scaffold (What changes / Why / Verification / Notes).

### Fixed

- **Localhost dev 403 on `/package.json?import`**: the Footer used to import `package.json` directly to render the version badge, which Vite blocks via `fs.deny`. The version is now inlined at build time via Vite's `define` from the read at config load. The badge itself was removed in this release.
- **Hydration mismatch on the home page**: `Math.random` calls in `Hero`, `SparklesText`, `ParticleField`, `AnimatedGridBackground`, and `Meteors` ran at module load, producing different output between SSR and client. All five were moved into `$effect` so SSR renders an empty decoration layer and the client fills in after hydration.
- **Hydration mismatch on the scanner**: `auth.svelte.ts` was setting `loading = false` on the SSR path while the client started with `loading = true`. SSR now keeps `loading = true` so both initial renders match; `onAuthStateChanged` resolves the real state after hydration.
- **Google profile picture not loading**: the global `Referrer-Policy` was causing the Google CDN to reject avatar fetches that included a referer. The avatar `<img>` now sets `referrerpolicy="no-referrer"` so the CDN request is anonymous and reliable.
- **Mobile dashboard suggestion text overlap**: `.suggestion-card-header` is now flex-wrap on mobile, `.suggestion-summary` is line-clamped to two lines when collapsed and unclamped when expanded, and the platform chips hide on phone widths to reclaim space.
- **Mobile dashboard card width parity**: summary, suggestions, and Priority Focus Areas cards used to render at slightly different widths on phones. All three now share `1.75rem` mobile padding so they line up.
- **Mobile UserMenu dropdown centering**: when the avatar lives inside the hamburger column, the dropdown was right-anchored to the column edge. It now anchors via `left: 50%` with a centered translate plus a separate keyframe.
- **Mobile mini-bars visibility**: the summary mini-bars were collapsing to a few visible pixels because of fixed 80px label and tight gaps. Mobile rule widens labels to 110px, raises track height, and bumps the row gap so each ATS bar is readable.
- **Sample resume button burning LLM quota**: a one-click "Try with a sample resume" affordance fired a real LLM scan against a fictional resume on every press. It was removed entirely. The sample JD button stays because it only populates the textarea.
- **Users-served counter not animating**: the IntersectionObserver threshold on the hero stats strip lowered from 0.5 to 0.1 (10 percent visibility is enough on any viewport). Added a 1500ms safety fallback that triggers the count-up if the observer still hasn't fired after the count loads.
- **`prefers-reduced-motion`** now also kills `animation-delay`, `transition-delay`, and document-level `scroll-behavior`. JS-driven smooth scroll opts in via `$lib/a11y.ts`.
- **`scan_logs` writes** are sampled via deterministic hash (`PUBLIC_SCAN_LOG_SAMPLE_RATE`, default 1.0) so high-traffic deployments can dial the rate down without redeploying.
- **Skip post-save `loadHistory` reload**: `saveToHistory` mutates `scanHistory` locally, eliminating one Firestore read query per scan.
- **Focus indicators** restored on previously-suppressed inputs (SearchModal search-input, login `.field-input`, uploader privacy-link).
- **CSP report extension noise**: a new filter drops reports whose blocked-uri starts with `chrome-extension://`, `moz-extension://`, `safari-extension://`, or `safari-web-extension://` ahead of the throttle, so the per-minute cap is reserved for genuine violations.
- **Critical CVEs**: `jspdf` 4.2.0 to 4.2.1 (HTML injection) and transitive `protobufjs` to 7.5.5 via `firebase` bump (arbitrary code execution).
- **Em dashes purged** from every comment, log string, and SEO title that I introduced this cycle, per the project writing rule.

### Tests

- 336 tests passing (up from 223 at 0.2.0). Added coverage for the structured logger, JD library, service worker invariants, security headers, WCAG 2.2 AA contrast, LCP readiness, paste-resume parsing, and the no-raw-html guard.

## [0.2.0] - 2026-04-25

### Added

- **Share + OG pipeline**: dynamic `/api/og` PNG endpoint via `@vercel/og` (content-addressed by score/pass/total/delta, CDN-cached at `s-maxage=86400`); new `/share` landing page emits `og:image` pointing at `/api/og` so LinkedIn / X / iMessage previews show the user's actual score
- **ShareBadge polish**: "Copy share link" + "Share to X" buttons; LinkedIn share-text now appends the `/share` URL so its crawler can fetch the rich preview
- **Comparison band on dashboard**: "you went from 67 to 78 (+11)" with up/down/flat states and a Twitter share-intent on positive deltas
- **Per-card delta pill** anchored to each ScoreCard's score ring
- **Per-row delta** in the scan-history dropdown
- **Journey stats card on /history**: total improvement, best score, scan count, strongest-gain platform, days span
- **Score timeline SVG chart on /history**: line chart with hover tooltips, no chart-library dep
- **Live JD skill-extraction preview**: as the user types a JD, parse on a 400ms debounce and show detected role/industry/level + extracted skill chips (matched skills get a green check)
- **Before/after example templates** on expanded suggestion cards (7 categories) with one-click copy on each block
- **Cancellable in-flight scoring**: re-scan or reset aborts the prior fetch instead of leaking a stale response into state
- **Live retry-after countdown** in the LLM-fallback toast when `/api/analyze` returns 429
- **In-memory result cache** on `/api/analyze`, SHA-256 keyed by full prompt; same-input requests skip the LLM (verified live: 46s to 81ms, ~570x). Response shape adds `_cached` flag (additive, non-breaking)
- **Improved rate-limit response**: `Retry-After` header + `retryAfter` body field, distinguishes minute vs daily reason, no longer double-charges minute slots on daily failures
- **Auxiliary endpoints**: `/healthz` (JSON liveness probe), dynamic `/robots.txt` and `/sitemap.xml` (origin-tracking), `/api/csp-report` (logs CSP violations to Vercel logs)
- **Security headers via hooks**: HSTS, Referrer-Policy, Permissions-Policy, X-Content-Type-Options, X-Frame-Options DENY, plus `Content-Security-Policy-Report-Only`
- **Per-route SEO**: `SeoHead` component with og/twitter/canonical, plus JSON-LD `SoftwareApplication` on the landing page
- **Branded `+error.svelte`** for 404 / 429 / 5xx
- **Custom `/docs/[...slug]` catchall** for the Astro docs build with path-traversal protection (replaces hooks-based docs serving)
- **Login form hardening**: email normalization (trim + lowercase) prevents duplicate-account bug from casing/whitespace; displayName maxlength

### Changed

- **Firebase SDK lazy-loaded** out of the root layout chunk (~488kb no longer ships to landing-page visitors who never sign in)
- **`@vercel/og` response re-wrapped** so `Cache-Control` actually applies (the constructor's headers option concatenates rather than replaces)
- **Migrated `$app/stores` to `$app/state`** (deprecated in newer SvelteKit)
- **Single source of truth for `<meta name="robots">`**: removed the static tag from `app.html`; `SeoHead` now emits exactly one tag (indexable or noindex per route) so noIndex pages no longer ship conflicting directives
- **`/api/og` runtime**: moved off the deprecated `runtime: 'edge'` config to default node runtime

### Fixed

- **`[object Object]` rendered in per-platform suggestions**: `ScoreBreakdown.svelte` interpolated structured suggestions without type-narrowing. Fixed with `suggestionText` / `suggestionDetails` helpers (same pattern report.ts already used). Hardened the equivalent fallback branch in `ScoreDashboard.svelte` with a `typeof` guard
- **Rate-limiter cleanup throttled** to once per 30s so it doesn't run O(n) on every request once the IP map exceeds threshold (real perf cliff at scale)
- **Snapshot-at-`startScoring`** fixes a race where a rapid re-scan compared against the wrong "previous" entry while the firestore save was still in flight
- **Production build error**: moved docs serving out of `hooks.server.ts` into a `/docs/[...slug]` catchall so node-only `fs/path` imports don't pollute the shared bundle (was a real prod-blocking error from the edge bundler trying to resolve Node built-ins)
- **JD-preview unhandled rejection**: debounced parser now wraps the IIFE in try/catch so transient parse failures don't surface as unhandled rejections
- **Pass/total tampering**: `/api/og` and `/share` now clamp `pass` to `<= total` so a crafted URL like `?pass=6&total=1` cannot render impossible text
- **Timeline y-coordinate clamped** to `[0, 100]` so anomalous out-of-range scores still render inside the chart padding box
- **Suggestion copy buttons**: outer suggestion-card changed from `<button>` to `<div role="button">` so the inner copy `<button>`s are valid HTML (no nested interactive elements)

### Tests

- 184 tests passing (started at 106): added coverage for classification, fallback, cache, rate-limiter, comparison, timeline, journey, suggestion templates

## [0.1.0] - 2026-02-20

### Added

- **Resume Parser**: PDF parsing with pdfjs-dist in Web Worker, DOCX parsing with mammoth, section detection (contact, summary, experience, education, skills, projects, certifications), contact info extraction, date normalization
- **NLP Engine**: Custom tokenizer with stemming and normalization, TF-IDF implementation, skills synonym database (8+ industries), skills taxonomy with 250+ skills, exact + fuzzy keyword matching, n-gram extraction
- **Scoring Engine**: 6 ATS system profiles (Workday, Taleo, iCIMS, Greenhouse, Lever, SuccessFactors), formatting scorer, keyword matcher, section completeness scorer, experience scorer with quantification detection, education scorer with degree matching
- **Job Description Parser**: Rule-based JD extraction, skill categorization (required vs preferred), experience level detection, education requirement detection, role type classification, industry context detection
- **LLM Integration**: Google Gemini 2.0 Flash proxy via SvelteKit server endpoints, semantic JD analysis, smart suggestions, graceful fallback to rule-based when quota exhausted
- **Landing Page**: Hero with animated mesh gradient background, FlipWords ATS name cycling, SparklesText on gradient heading, NumberTicker animated counters, MovingBorder score preview cards, TextGenerateEffect description reveal, floating particles, mouse-tracking glow
- **Features Section**: 6 feature cards with SVG icons, gradient backgrounds, spotlight hover effect, section badge
- **How It Works Section**: 4-step timeline with gradient connectors, step cards with icons
- **Footer**: 4-column layout with Logo, product links, resources, legal info, social links
- **Scanner Page**: Resume upload (drag-and-drop, PDF/DOCX), job description input with toggle, background gradient orbs, scan/reset actions with loading states
- **Score Dashboard**: Summary card with average score, pass rate, mode badge, 6 ATS score cards with animated ring progress, keyword summary, breakdown bars, deduplicated suggestions
- **Animated UI Components**: FlipWords, NumberTicker, TextGenerateEffect, SparklesText, MovingBorder (all native Svelte, inspired by Aceternity/Magic UI)
- **Design System**: Dark glassmorphic theme, CSS custom properties, Open Props tokens, Geist font, scoped styles per component
- **Testing**: 106 unit/integration tests covering parser, scorer, NLP, job-parser, and full pipeline
- **CI/CD**: GitHub Actions for lint, typecheck, test, and build
- **Documentation**: README, CONTRIBUTING, SECURITY, CODE_OF_CONDUCT, CHANGELOG

### Technical Details

- SvelteKit 5 with Svelte 5 runes ($state, $derived, $effect, $props)
- TypeScript strict mode, 0 type errors across 410+ files
- Vercel deployment with adapter-vercel
- pnpm package manager
- ESLint + Prettier + svelte-check
- Vitest for unit testing, Playwright for E2E
