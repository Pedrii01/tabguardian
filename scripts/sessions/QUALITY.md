# Relationship quality and evaluation

**Keep the graph read-only.** The new review removes many historical errors but also suppresses useful evidence. On fresh synthetic sessions it removes four errors at the cost of four correct links. The operating point is unsuitable for native grouping.

## Reproduce

Use the repository lockfile, Node 24 and the pinned local MiniLM-L6 q8 files described in [SEMANTIC.md](../../SEMANTIC.md). Run from the project root.

```sh
node scripts/sessions/quality.js development
node scripts/sessions/quality.js calibration
node scripts/sessions/quality.js held-out
node scripts/sessions/quality.js fresh
npm run benchmark:sessions -- scale
node --test
npm run build:dev
npm run build
# Set CHROME_BIN to the executable for Chrome for Testing
node scripts/benchmark-extraction.js
node scripts/smoke-subject.js --graph
```

The evaluator emits JSON lines per session and aggregate, including false-positive keys with the review reason or “retained”, newly missed target keys, typed probes, timings and RSS. It runs the existing semantic planner first with a fresh provider per session, exactly as in compare.js. The planner never consumes graph output. The planner column measures pairs in validated proposals, with no Chrome calls. The optional production page-understanding mode is a separate planner path. The Chrome test exercises both modes.

## Baseline and decision rule

Before editing, `npm run benchmark:sessions -- held-out` reproduced 26/29 target candidates out of 72 and 6/10 correct planner pairs out of 29 targets. The previous Milestone 1 report recorded 23/45 positive edges. The working tree produced 23/42. Lexical proposal counts also differed (5 TP and 4 FP versus the recorded 7 and 10). The earlier exact source snapshot was unavailable, so attribution of the difference is unresolved. The evaluator's “before” column replays the original conceptEdge predicate over unchanged types and confidence from the very same inference and reproduces the pre-edit count.

The graph indexes metadata, nominates at most 12 metadata peers per node and skips lists over 16. It scores up to 48 informative nodes in window/privacy partitions, unioning each node's top semantic neighbour with metadata pairs. The cosine floor remains 0.40. One canonical pair is shared between adjacency lists. Contradictions veto admission. Scoped issues, projects and explicit identity conflicts carry high categorical confidence. Focused topics and semantically supported concepts typically carry medium confidence. These are facts about the relationship, not probabilities of a shared task.

The old predicate accepted any non-low, non-contradictory edge with a type beyond unrelated or broad intent. The new task-support review preserves these facts and adds a caution to questionable edges before constructing the positive set. The only new decisions are abstentions. It never changes retrieval, creates an identity, runs a model or calls Chrome.

| Failure | Origin and diagnosis | Response |
| --- | --- | --- |
| Same technology across careers and technical work | Role extraction and scoring. A salary or interview page could match a technical page without an explicit learning role. | Abstain on unmatched recruitment/interview roles. Scoped issue identity does not yield to a stray keyword. Existing contradictions still win. |
| Same project, separate tasks | Edge scoring. Project confidence carried into task acceptance even where the project name was the only evidence. | Look for additional detail, subject family, paired implementation cues or complementary roles. This can miss real tasks spanning different technical roles. |
| Same technology across projects | Explicit conflicting identities were already vetoed. Unknown identity and general references could still connect the two sides. | Detect competing comparable project identities around a learning/reference node before reviewing individual edges. Preserve the node's unknown identity. |
| Reference as a bridge | Graph construction. Independent pair decisions in parallel-backends and two-service-migrations allowed a generic guide to support competing projects. | Review the original neighbours together. No transitive links or order-based winner. A reference with one apparent project can still be wrong. |
| Generic terms and similar wording | Representation and admission. A single place name or ambiguous term plus cosine supported unrelated tasks. | Abstain for a lone nonreciprocal term without topic, subject, project, shared role or complementary workflow support. Research synonyms are a casualty. |
| Ambiguous entities and bad neighbours | Candidate ranking can pair the ordinary and technical senses of Python even reciprocally. Scoring ignored the entity detector's rejection. | Retain the candidate but respect the differing entity interpretation. Unregistered homonyms remain difficult. |
| Incorrect identity | No evidence of reversed repository ownership or unscoped issue IDs in the audited failures. Missing labels in observable metadata differ from conflicting identities. | No changes to extraction or project constraints. Regression probes cover equal issue numbers across forks, descriptive project titles and multiple issues. |
| Directionality | Nomination can be one-way. The shared adjacency object and deterministic score/ID sort were correct. | Keep the ranking and test ties, shuffled order, asymmetric nomination and deduplication. Reciprocal attraction alone remains fallible. |

## Data and methods

All data are manually authored English fixtures. No user histories, page downloads or external labels were used. Each task is one plausible concrete outcome, such as fixing a build or choosing a product. All pairs within that task are targets. Other pairs, including null-task pages, are negatives. Parent activity/project labels can describe work outside a repository and remain evaluator-only. A cross-project FP is an incorrect pair with two different known evaluator project labels. This does not imply a violated explicit repository veto. Unknown project labels are excluded from that count.

The historical development, calibration and held-out splits retain 12/8/12 sessions and 62/40/64 tabs. The historical holdout has been seen in prior investigations. Development and calibration each add two separately reported four-page workspaces. New development covers separate goals in one repository and overloaded terms. Calibration covers learning versus job search and competing repositories. The fresh holdout has ten additional scenarios with 42 tabs. The graph rules were frozen before running either post-change holdout. No thresholds were fitted. New examples were written by the implementer, without independent annotation. Future tuning should reserve new unseen sessions.

Each new row includes synthetic extracted fields via view-fixtures.js. These enter only the separately reported subject-vector experiment, using Stage 2's identity-aware provider. Graph facets still use the original tab metadata. No model receives truth, task labels or probes. The subject arm can also omit similarities under identity vetoes, so the comparison cannot isolate text enrichment alone.

Pairs are counted within each session, then counts are summed across sessions before calculating ratios. Precision is TP/(TP+FP), recall TP/(TP+FN), F1 is 2TP/(2TP+FP+FN), and false-positive rate FP divided by all eligible same-window and same-privacy negative pairs, including unretrieved pairs. All fixture targets are eligible. Undefined ratios are null. Typed probes test selected binary facts, with an absent edge counted as no predicted type. They do not measure complete multi-label accuracy. Candidate nomination is distinct from positive admission and both are distinct from planner grouping.

## Results

Counts in this table are TP/FP/FN. Original and reviewed use identical candidate sets.

| Split | Candidates | Original edges | Reviewed edges | Semantic planner |
| --- | --- | --- | --- | --- |
| Development | 28/31/6 | 23/9/11 | 20/2/14 | 8/1/26 |
| Development extra | 2/10/0 | 2/8/0 | 2/2/0 | 2/5/0 |
| Calibration | 17/20/2 | 16/6/3 | 15/0/4 | 1/1/18 |
| Calibration extra | 2/8/0 | 2/5/0 | 2/0/0 | 1/0/1 |
| Historical held-out | 26/46/3 | 23/19/6 | 20/2/9 | 6/4/23 |
| Fresh held-out | 19/27/5 | 15/14/9 | 11/10/13 | 5/11/19 |

Historical edge FP counts fell by nine single-term, five career, two project-only and one ambiguous-entity cases. The three lost true links were one project-only and two single-term cases. The remaining errors were a general PostgreSQL reference and a project launch email. Five labelled cross-project FP disappeared. Fresh cross-project FP stayed at eight. In fresh sessions the original and revised positive-edge F1 scores were 56.60% and 48.89%. The separate subject arm retrieved 20/24 out of 48 and accepted 14/23, with eight cross-project FP. Fresh binary fact probes passed 17/17 (topic 1, project 7, task 5, contradiction 3, complementary workflow 1). Many false-positive links have correct individual facts.

### Fresh held-out reconciliation

The 42 tabs form 68 eligible unordered pairs across ten sessions. The labels define 24 positives and 44 negatives. Each cell below shows TP/FP. The five rows with reviewed false positives contribute 3 + 1 + 2 + 2 + 2 = 10. The first three are Learn TypeScript pairs 1/3, 1/4 and 3/4. The other nine rows total 11/7.

| Fresh scenario | Candidates | Before | Reviewed | Planner | Subject candidates | Subject reviewed |
| --- | --- | --- | --- | --- | --- | --- |
| Learn TypeScript | 1/3 | 0/3 | 0/3 | 0/3 | 1/4 | 1/3 |
| Research noise | 3/3 | 3/1 | 1/0 | 0/0 | 3/3 | 1/0 |
| Debug build | 1/2 | 1/0 | 1/0 | 1/2 | 1/2 | 1/0 |
| Parallel projects | 2/5 | 2/2 | 1/0 | 1/0 | 2/5 | 1/0 |
| Compare hosting | 2/1 | 1/0 | 1/0 | 1/0 | 2/1 | 2/0 |
| Shop for lights | 3/3 | 3/1 | 3/0 | 0/0 | 3/3 | 3/0 |
| Documentation and code | 2/3 | 1/1 | 1/1 | 0/1 | 2/3 | 1/1 |
| Database incident | 2/2 | 1/2 | 1/2 | 1/2 | 3/2 | 2/2 |
| Shared keywords | 1/3 | 1/2 | 1/2 | 0/1 | 1/3 | 1/1 |
| Switching activities | 2/2 | 2/2 | 1/2 | 1/2 | 2/2 | 1/2 |
| **Total** | **19/27** | **15/14** | **11/10** | **5/11** | **20/28** | **14/9** |

| Arm | Predicted | TP | FP | FN | TN | Precision | Recall | F1 | FPR | Cross-project FP |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Candidates | 46 | 19 | 27 | 5 | 17 | 41.30% | 79.17% | 54.29% | 61.36% | 12 |
| Before | 29 | 15 | 14 | 9 | 30 | 51.72% | 62.50% | 56.60% | 31.82% | 8 |
| Reviewed | 21 | 11 | 10 | 13 | 34 | 52.38% | 45.83% | 48.89% | 22.73% | 8 |
| Planner | 16 | 5 | 11 | 19 | 33 | 31.25% | 20.83% | 25.00% | 25.00% | 8 |
| Subject candidates | 48 | 20 | 28 | 4 | 16 | 41.67% | 83.33% | 55.56% | 63.64% | 13 |
| Subject reviewed | 23 | 14 | 9 | 10 | 35 | 60.87% | 58.33% | 59.57% | 20.45% | 8 |

Both graph runs use the same tabs, labels, metadata nominations, scoring rules and admission predicate. The standard provider reuses the planner cache. The subject provider starts fresh, embeds structured subject text and withholds similarity for conflicting identities. Seven pair comparisons returned no subject score in this run. The semantic rankings changed, adding four candidates and dropping two. The same scoring and review functions therefore received different evidence. Typed probes and the planner column belong to the standard run only.

Fresh misses include the Git rename step of a build repair and useful research sources connected by one term. Retained errors include TypeScript course versus compiler configuration and engineer openings, backup versus database locking, boots versus software and travel versus concert tickets. Do not special-case these holdout titles.

## Cost and validation

At 100 synthetic tabs, five-run component medians before/after were 4.76/4.88 ms for retrieval, 5.06/6.70 ms for non-provider graph work excluding retrieval, 68.48/71.20 ms for analysis and 145.98/150.29 ms including the planner. Afterward construction took 3.65 ms and scoring 2.98 ms including 0.52 ms for review. Both runs used 48 inputs, 12 hits and five extra model batches. Independent medians need not add up.

The fresh Node run measured 107.62 ms initialization, 6.46 ms first single inference, 2.13 ms median warm single inference and 88.73 MiB process RSS increase including model and comparison arms. Ten graph sessions took 51.23 ms total after planner cache warmup, with 41 inputs, 10 hits and nine calls. Immediate repeats took 6.52 ms with 41 hits and no calls. Timings vary by machine and q8 batch.

The isolated production Chrome test used loopback pages and blocked external DNS. Explicit graph invocation from the test popup took 549.1 ms cold and 2.3 ms cached, returning the same positives with five cache hits. A simulated inference failure preserved deterministic contradictions. Extraction, manual and owned group exclusion, unchanged native layout and ownership, grouping through the existing path, undo and restart were checked. No external extension requests were observed. A separate extraction test checked in-place stale content. Worker interruption and journal fault cases are covered by mocked Node tests, not by killing Chrome mid-mutation.

## Manual validation before integration

1. Use a disposable Chrome profile with only the production build loaded. Obtain consent and avoid sensitive sites. Record intended task sets and separate project boundaries locally before testing. Use anonymous tab numbers.
2. Open independent workflows across windows. Include a shared reference, unrelated tasks in one repository, a manual group and a tab moved by hand. Leave an unrelated page active. Save expected groups and deliberate exclusions.
3. From the extension options page DevTools, use the read-only example below on normal, non-sensitive pages. Review pairs locally against the prewritten labels. Do not export URLs, text, vectors or graph objects.
4. Check that membership and layout stay unchanged. Test the popup switch separately, verify protected groups, undo, repeat after navigation and restart. Do not treat popup groups as graph predictions. Record misses, incorrect pairs and unknown project identities separately.

```js
const { analyzeSession } = await import("../core/autogroup/graph/graph-analysis.js")
const { createProvider } = await import("../core/autogroup/semantic/provider.js")
const { createClient } = await import("../semantic/client.js")
const { createStorage } = await import("../core/storage.js")
const { readActivity } = await import("../core/tabs.js")
const { restriction } = await import("../core/autogroup/extraction/privacy.js")
const store = createStorage(chrome)
const { placements } = await store.inspectGrouping()
const sites = await store.getExtractionExclusions()
const all = await readActivity(chrome, await chrome.tabs.query({windowType:"normal"}))
const tabs = all.filter(tab => !restriction(tab, placements, sites))
const client = createClient()
try {
  const provider = createProvider(async texts => (await client.embed(texts)).vectors)
  const result = await analyzeSession({tabs, placements}, provider)
  console.log([...result.candidates], [...result.positive], result.stats)
} finally {
  client.close()
}
```
