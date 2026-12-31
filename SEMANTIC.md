# Local semantic AutoGroup

## Build and run

Use Node 24.15 or newer and the repository lockfile. For a fresh checkout, run these commands from the root.

```sh
npm ci
npm run model:prepare
npm run build:dev
npm run build
node --test
npm run benchmark
```

Only dependency installation and initial model preparation require a network connection. The preparation script downloads four pinned model files from Hugging Face into `build/models/` and verifies SHA-256 digests. Both builds verify those files again offline. A missing or corrupt model stops the build. The installed extension loads the packaged files under its own origin. It never downloads a model. Use a fresh output directory for release packaging because the build overwrites matching files and leaves other files in place.

1. In a separate Chrome profile, enable Developer mode at `chrome://extensions`. Load unpacked from `dist/development`. Click **Reload** after rebuilding. A browser restart alone can retain an earlier unpacked worker.
2. Copy the extension ID. Open `chrome-extension://<id>/semantic/diagnostics.html`, disconnect from the network and click **Run offline check**. Expect 384 dimensions, norm near 1 and a higher score for two SQL sentences than for pottery. This page uses fixed synthetic inputs. It never reads tabs.
3. For a grouping check, open two ordinary HTTP pages titled “Redis documentation” and “Cache invalidation strategies” on simple paths like `/a` and `/b`. Keep a third tab active. Turn on AutoGroup once. Look for **Caching** in Chrome's tab strip. Turn it off to test undo. Use a separate manual group as a control. AutoGroup operates across all accessible normal windows.
4. Load `dist/production` for the minified worker without diagnostics. Use one installed copy at a time. Loading the source root or the HTTP popup preview keeps the original lexical planner.

The deterministic tests run without downloaded models. The real model benchmark runs locally with Node's ONNX CPU binding. For the optional smaller model comparison, run `npm run model:prepare -- --l3` and `npm run benchmark -- --l3`. Only L6 ships in the extension.

## Optional page understanding (Stage 3)

In a packaged build, choose **Next AutoGroup run** in the popup and enable **Use page understanding for AutoGroup**. The setting defaults to off. Changes apply to the next explicit run. If AutoGroup is already on, switching it off invokes the existing undo operation. Changing modes by itself never groups or ungroups tabs.

The beta uses [Stage 1 extraction](PAGE-CONTEXT.md) and the [subject and task views](MULTI-VIEW.md) in `core/autogroup/representation/planning.js`. It skips private, protected, excluded and inaccessible pages and windows without peers. More than 48 eligible pages in windows with peers stops the run. The planning deadline is 12 seconds. A failed model batch, cancellation or stale read stops analysis. Disable the beta explicitly to return to the original mode.

Within a window the planner filters conflicts and scores compatible pairs with local subject vectors. Same-topic matches with specific, disjoint heading terms must also pass subject verification. Other strong lexical matches can skip verification. New subjects combine title, heading and optional prose evidence through the shared verifier below. Sparse headings that repeat the title can reuse the enriched metadata representation. A shared project requires a scoped issue or additional task evidence including a selective task vector check. Purpose rules supply supporting signals and workflow vetoes without purpose embeddings. An unscoped supporting page can join a compatible project when a diagnostic identifier or two specific shared terms link them and both subject and task checks pass. Competing project or issue matches veto that association. The page retains its unknown project identity. The same complete-link planner and executor handle all proposals.

The beta uses a separate bounded memory cache of fingerprints and vectors. New heading-derived groups use a digest of shared terms as a context ID and the title **Related pages**. That digest is sensitive and can reveal repeated subjects. Raw extracted prose stays out of storage. Immediately after the pending journal checkpoint the executor rechecks opt-in, document identity, current content, activity and native state before creating a group. Chrome provides no atomic read-and-group transaction.

Run `node scripts/sessions/benchmark-subject.js` to compare planner proposals on the Stage 2 fixtures and mixed scenarios. Times exclude live extraction. Use `CHROME_BIN=/path/to/chrome node scripts/smoke-subject.js` after building production for a disposable profile with loopback fixtures, external DNS blocked, native grouping, undo, mode switching and restart checks.

## Default mode data flow and safety

- `engine.js` keeps the popup command checks and operation lock. Explicit grouping commands can call `semantic/browser.js`. The read-only plan, status, popup opening, tab events and startup never start inference.
- `semantic/planning.js` applies existing exclusions, partitions by window and incognito status and skips selected, audible, non-discardable and potentially downloading tabs for semantic processing. Lexical planning also excludes protected activity. `executor.js` rechecks activity on every proposal before and after the journal checkpoint.
- `task-context.js` indexes known entities, eight narrow subject families, repository identities and explicit project titles with implementation cues. It uses the original topic and intent detectors. Lists larger than 16 bypass exhaustive rule expansion and remain eligible for bounded neighbour retrieval. Comparisons and ambiguous entities cannot initiate semantic matches.
- A structured heading such as “Introduction - Redis Documentation” can establish lexical focus. The heading and entity count as one title signal. Both the new heading path and semantic verification exclude protected activity and recheck it before execution.
- Strong same-topic references skip inference. For a weak pair, verification requires a shared known topic, an official or primary anchor and a recognizable guide title, documentation section or applied title such as “Deploying with Kubernetes” paired with a reference. A `verified-reference` edge supports just that pair in its original topic bucket. It cannot nominate a broader group such as Caching. If verification is unavailable, the ordinary lexical score stands.
- `task-clustering.js` vetoes conflicting projects and workflows before inference. A shared subject needs corroborating cosine similarity. Strong task evidence requires the same repository or matching “Project NAME” titles with implementation cues on both sides. High cosine alone cannot establish a shared task. Close competing subjects lead to abstention. Admitted semantic edges retain their cosine for ranking. These rule strengths and cosine scores have different scales. Neither estimates probability.
- `planner.js` tries specific lexical topics, then semantic candidates, then broader intents. Explicit project conflicts constrain the lexical passes too. Existing complete-link admission requires a matching edge for every pair. Native group creation, duplicate checks, validation, ownership, journal, recovery and undo stay in the existing pipeline. Semantic groups use existing `topic:` IDs and require no storage migration.
- For local debugging, `planWithEvidence(input, provider)` returns a validated plan and a transient evidence map keyed by `windowId/incognito`. Each edge records its reason, quality and cosine when computed. Each window reports inputs, cache hits and model calls. These details stay out of popup messages and persistent storage.

## Bounded discovery

The default planner uses title and URL metadata. Only opt-in page analysis reads page content. The default planner gives existing rule candidates first access to a 48-tab budget. It offers each qualifying window two slots, then distributes the remainder one slot per round. Window and tab order are deterministic. A selected window may have too few compatible peers. Overflow stays eligible for ordinary lexical grouping. A repeat with an unchanged workspace can defer the same tabs again. The beta retains its explicit 48-page safety limit.

Within the budget, `semantic/discovery.js` computes exact window-local similarities for compatible pages, bounded by 1,128 unordered pairs. It retains the union of up to four nearest neighbours per page above the existing subject cutoff, alongside the deterministic candidates. Strong known-topic pairs can still skip redundant inference. Neither the experimental graph nor a new subject dictionary is required.

[General verification](scripts/sessions/VERIFICATION.md) runs on retrieved neighbours outside deterministic subject and project checks. `semantic/verification.js` combines filtered title terms, optional page evidence, specificity, cosine, reciprocal rank and the weaker of the two leads over alternatives. Resource roles add limited support. A shared subject can qualify without any resource label. When labels share no specific words, mutual first place requires additional prose agreement or complementary roles with separate semantic safeguards. Identical vectors alone cannot establish a relationship.

Independent terms exclude URL paths and encoder aliases. Page-derived identities use a digest and a generic title. A single common word with competing qualifications can also veto a repeated URL term. A closed set of at least three mutually verified pages can use the strongest pair’s name when every member has the same closed neighbourhood. Alternative names still participate in collision checks. Missing edges and outside competitors prevent reconciliation.

Strong project hypotheses take priority. Among competing hypotheses a lead of 0.15 can select one. Accepted edges map cosine into the planner's valid relationship interval using 0.80 + 0.20 × cosine. Complete-link selection prefers size, then the highest minimum pair score, then stable order. No absent semantic edge is inferred through an intermediate tab.

In `dist/development`, inspect `globalThis.autoGroupDiagnostics` in the extension service worker console after an explicit run. It records the latest run's eligibility, deferred count, representations, actual worker batches, hits, retained neighbours, relationship outcomes and score range, proposal sizes and evidence types, fallback or failure classification, and native result counts. An accepted pair outside the final groups may have lost to another pass or failed complete-link admission. The snapshot expires with the worker. It contains no tab IDs, URLs, titles, page text or model vectors. Production ships a null collector. No telemetry is sent.

Run `node scripts/sessions/check-discovery.js` with local assets for the development examples. See [the held-out evaluation](scripts/sessions/DISCOVERY.md) for comparisons, latency and limitations.

## Runtime and privacy

The esbuild worker bundles Transformers.js 4.4.0 with the WASM-only ONNX Runtime Web 1.31.1 factory. It uses single-threaded CPU inference, a matching local SIMD binary, q8 [MiniLM-L6-v2](https://huggingface.co/Xenova/all-MiniLM-L6-v2), mean pooling and normalized 384-dimensional vectors. The model files total 23,685,047 bytes. The WASM file adds 14,848,852 bytes. The full unpacked production build measured 115,463,520 bytes including the existing artwork. WebGPU was left out to keep a single tested execution path.

The existing MV3 service worker remains the coordinator. [Extension service workers restrict dynamic imports](https://developer.chrome.com/docs/extensions/develop/concepts/service-workers/basics), and a hanging synchronous WASM call there would stall unrelated extension work. Only generated manifests add [offscreen](https://developer.chrome.com/docs/extensions/reference/api/offscreen) with reason `WORKERS` to host a terminable module worker independent of popup lifetime. The [extension CSP](https://developer.chrome.com/docs/extensions/reference/manifest/content-security-policy) permits local WASM compilation and restricts scripts, workers and connections to the extension origin. No new host access or public inference endpoint is required. Transformers' default CDN paths are overridden before pipeline creation. Store review and compatibility with every Chrome version have not been verified.

`browser.js` accepts a port from the extension's offscreen document only. `client.js`, `offscreen.js` and `worker.js` handle one batch at a time. `model.js` shares initialization and allows retries. In original mode the 4-second browser deadline bounds planning and cleanup. A 10-second client timeout covers standalone diagnostics. Worker failure, timeout or invalid output falls back to the lexical planner. Uncached runs pay startup again after the document closes.

`embeddings.js` uses up to 240 characters of normalized title, selected path terms and recognized entity descriptions. The URL contribution excludes queries, fragments, repository owners and video IDs. Titles and path words can still be sensitive. Original mode uses no page body. Both modes avoid telemetry and external inference. `provider.js` batches up to eight inputs and validates output via `similarity.js`. `cache.js` holds 128 entries at most in worker memory, keyed by model, window, privacy mode and exact derived text. Incognito bypasses the cache. Service worker shutdown clears it. Existing storage and native group titles can reveal a subject or project name.

## Measurements and limits

These are synthetic regression results for the **combined planner**. Each labelled pair is a separate workspace. The 24 calibration pairs in `scripts/relationships.js` were used to sweep cutoffs. For L6, subject cosine 0.40 and project cosine 0.30 were the highest tested cutoffs retaining 9 of 10 positives with zero false positives in their respective sweeps. Only two positive project examples informed calibration. Recalibrate when changing the model, provider or text representation.

| Synthetic cases | Lexical precision / recall | L6 precision / recall | L3 precision / recall |
| --- | --- | --- | --- |
| 29 evaluation pairs | 42.9% / 25.0% | 100% / 83.3% | 91.7% / 91.7% |
| 20 extra pairs | 50.0% / 37.5% | 100% / 87.5% | 85.7% / 75.0% |
| 20 pairs with URL paths | 75.0% / 30.0% | 100% / 80.0% | 100% / 70.0% |

The table shows reruns after refinement. The initial 29-pair L6 run at 0.33 produced 11 true positives and one false positive involving different projects. The first extra check produced 7 true positives and one false positive involving municipal garbage collection. The first URL-path check found 8 true positives and one false positive involving JavaScript jobs and documentation. Those failures informed the rules. The sets are small, English-centric and no longer independent estimates of real-world accuracy. Benefits include rule changes as well as inference. L3 was faster but confused browser cache settings with server caching. L6 missed one of two named projects in a six-tab workspace. L3 separated both correctly. Neither crossed the project boundary.

On macOS arm64 with Node 24.15, a sample L6 run measured 102 ms initialization, 1.83 ms warm single input and 9.21 ms for eight inputs (medians of seven warm calls), with a 78.5 MiB process RSS increase. L3 measured 85 ms, 1.20 ms, 5.32 ms and 75.3 MiB respectively. RSS includes the runtime. Over the 29 evaluation workspaces L6 used 11 calls and 37.8 ms with the model already loaded. Repeating them hit all 22 cached inputs, used zero calls and took 3.7 ms. Timings vary with host load.

Chrome for Testing 159.0.8154.112 with external DNS blocked measured 372 ms from diagnostic request to first vector, 288 ms model initialization, 9.1 ms warm inference and 21.9 ms for three inputs. Related and unrelated cosines were 0.738 and 0.080. In production, six synthetic HTTP tabs including a manual group took 438 ms to enable and 12 ms on a cached repeat after undo. After restarting the same profile those timings were 470 ms and 15 ms. Only the caching pair grouped. Both undo cycles preserved the manual group on both launches.

Dynamic q8 scores near a cutoff can change with batch composition and backend. Clear contradictions are filtered before embedding. Other borderline matches may still vary. The narrow retrieval vocabulary limits recall, especially for unnamed projects, other languages and unfamiliar activities. The engine cannot infer a development project from an arbitrary collection of framework pages.


## Production proposal evaluation

See [the paired synthetic holdout](scripts/sessions/PRODUCTION.md) for measured improvements, missed pairs and the trade-off from restricting links between repository issues and unscoped pages. In both modes different issues within one repository and explicit task conflicts veto complete-link membership. Broad intent cannot override distinct high-confidence topic identities. The experimental graph supplies no production proposals.
