# Stage 2 • Local multi-view representation

The standalone Stage 2 experiment remains read-only. [Stage 3](SEMANTIC.md) separately uses the subject and task views for opt-in AutoGroup runs. In a packaged extension document, supply a client from `semantic/client.js` to `createPageAnalysis(chrome, store, client)` from `core/autogroup/representation/browser.js`. Call `analyze(tabs, signal)` on a small same-window selection. Use only the current result's `similarity(leftId, rightId, view)` and `identity(leftId, rightId)` during the request. Call `clear()` and close the client when finished. This path reads Stage 1 snapshots before and after inference. It rejects private tabs and discards the batch on refused or changed extraction. No ongoing observation is installed.

## Inputs and lifetime

- A uses the existing 240-character normalized title, selected path terms and entity enrichment.
- B uses title, main heading, secondary headings and description. C reserves space for an introduction when present. Without a snapshot both fall back to A.
- D prioritizes non-generic heading, title and sections, then description and introductory prose. NFKC normalization, lowercase and whitespace cleanup preserve Unicode and technical punctuation.
- E embeds an ordered list of deterministic page purposes. Missing purpose produces no vector. A video can be educational or entertainment. The tags are computed before inference.
- F combines available task evidence from project names, repository basename, roles, headings and prose. Full repository and issue scope are compared separately. Matching content never establishes project identity.
- G ranks by a weighted mean of D, F and E with weights 6, 3 and 1. D is required. Missing optional scores are omitted and the denominator adjusted. These are experimental fixed weights, without optimization on the evaluation split.

The provider accepts Stage 1 shaped snapshots. Only omit a snapshot for a metadata-only experiment. A failed extraction cannot be substituted with an empty successful one. Invalid batches yield null, never partial scores. A new prepare retires older scorers. Use a fresh request when tabs change. An old score is not a live browser-state check.

Only normalized vectors and SHA-256 input fingerprints are cached. The key includes the representation version, model, window and exact normalized model text. Equal inputs across views can share a vector. Keeping identity outside vectors allows fresh constraints even on cache hits. Update the version for incompatible preprocessing or model revisions. The 128-entry memory-only LRU holds at most 192 KiB of raw float32 vector payload, excluding keys, request data, scoring copies and model/runtime memory. Treat fingerprints and vectors as sensitive.

## Evaluation

Run each split separately with the existing pinned local model assets:

```sh
node scripts/sessions/benchmark-views.js development
node scripts/sessions/benchmark-views.js calibration
node scripts/sessions/benchmark-views.js held-out
node scripts/sessions/benchmark-views.js evaluation
```

The first three splits use existing session fixtures. Calibration also includes one separate pottery session. The six fresh evaluation sessions have manually written Stage 1 shaped fields and 12 labelled same-task pairs across 30 pages. No labels enter the provider. Historical sessions lack DOM samples and independent purpose/subject labels. Their zero counts for generic bridges and different-task same-subject errors are unmeasured. They have been examined during previous work and are not sealed generalization tests.

For each arm use the graph's one-neighbor semantic nomination per eligible page within each window, union unordered nominations, then apply the existing subject cutoff of 0.40. Explicit project conflicts and different issue IDs under one repository are vetoed before ranking. Count target task pairs retrieved before the cutoff and TP/FP after it. No metadata nominations, task admission rules, transitive closure or clustering are applied. These are similarity probes, not validated relationships or Chrome groups. Cross-project counts use only predicted pairs with two evaluator project labels. A bridge is an unlabelled generic page with positive links to two different labelled tasks.

### Fresh evaluation results

| View | Retrieved / 12 | TP / FP | Same subject, wrong task | Generic bridges | Calls / unique inputs | Mean ms per session |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| A | 7 | 5 / 6 | 0 | 1 | 6 / 26 | 4.02 |
| B | 10 | 8 / 4 | 2 | 0 | 6 / 27 | 6.66 |
| C | 12 | 12 / 0 | 0 | 0 | 6 / 28 | 11.02 |
| D | 12 | 12 / 0 | 0 | 0 | 6 / 28 | 10.61 |
| E | 7 | 7 / 2 | 2 | 0 | 6 / 17 | 2.81 |
| F | 12 | 12 / 0 | 0 | 0 | 6 / 26 | 10.67 |
| G | 12 | 12 / 0 | 0 | 0 | 11 / 67 | 25.40 |

All arms had zero cross-project errors among four project-labelled predictions. The expected purpose appeared for 24 of 25 annotated pages, with 28 tags emitted on those pages. This checks inclusion only. The fictitious sensor session improved from zero of two target links for A to two for D and G.

On the historical held-out split A retrieved 22/29 with 18 TP and 10 FP. D and G each retrieved 20/29 with 19 TP and 8 FP. Each of these three arms crossed evaluator project boundaries 3 times among 14 labelled predictions. The three combined errors had unknown explicit identity. Generic similarity does not guarantee task agreement.

Timing uses median session means over three rotated runs on Node CPU with the model warmed, fresh per-session caches and extraction excluded. Every immediate repeat took zero model calls. Peak per-partition unique vector payload was 7.5 KiB for A and D and 22.5 KiB for G on the fresh split. RSS delta across all arms including the runtime was 105.75 MiB. The small synthetic set favors short, clear cues. Dynamic q8 batching can change borderline scores. The evidence favors further subject-view evaluation before paying for three embeddings by default.
