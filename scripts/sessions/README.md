# Milestone 1 — session evaluation and context graph

For the current baseline reproduction, graph review and fresh synthetic holdout, see [Relationship quality](QUALITY.md). The measurements below are historical.

The graph is read-only. The benchmark runs it alongside the validated semantic plan. The popup, background commands, storage schema and native grouping path do not invoke it. This makes the cost and accuracy of discovery visible before any grouping policy changes.

## Reproduction

From the repository root, follow the [local model setup](../../SEMANTIC.md) for Node and the pinned q8 MiniLM-L6-v2 files. The deterministic tests use mock vectors and need no model.

```sh
node --test
npm run benchmark:sessions -- development
npm run benchmark:sessions -- calibration
npm run benchmark:sessions -- scale
```

After freezing the rules and settings, run `npm run benchmark:sessions -- held-out` for aggregate evaluation. Only that command imports the held-out split. To investigate and tune against a held-out failure, first relocate the entire session into development and replace it with a fresh case. Record the split change before comparing new results. No held-out case was used for tuning in this milestone.

## Labels and scope

All examples are hand-authored English scenarios using illustrative URLs and familiar public site patterns. No browsing records were collected or pages fetched. The labels reflect one plausible user's goal. They are subjective, and no independent human annotation study was conducted.

| Split | Sessions | Tabs | Purpose |
| --- | ---: | ---: | --- |
| development.js | 12 | 62 | Explore retrieval, multi-project overlap, weak metadata, boundaries and delayed activity |
| calibration.js | 8 | 40 | Choose neighbour count and semantic cutoff across technical and general browsing |
| held-out.js | 12 | 64 | Frozen comparison with overlapping projects, travel, learning, purchases, productivity, entertainment, research and ambiguity |

Each row supplies a title, address, flat task label or null, optional parent project, optional minute of observed activity and optional window/privacy scope. Null tasks should remain ungrouped. A shared project can contain several distinct tasks. Labels stay in the evaluator. Tab ID, title, URL, window, privacy mode, native membership and optional synthetic activity are the only inputs. A tab can have one target flat group while its graph node retains multiple hypotheses. Order represents a mixture of concurrent activities. Equal times, long gaps and later revisits illustrate the limitations of the available clock.

## Architecture and evidence

- Existing `semantic/task-context.js` rejects ambiguous entities and comparison pages. `clustering.js` selects one candidate per pass and applies complete-link checks. A good cross-topic neighbour can be absent before scoring. The existing pair benchmark cannot quantify this loss across a workspace.
- [context-graph.js](../../core/autogroup/graph/context-graph.js) applies existing placement, tab and activity exclusions before indexing. Supply activity-enriched tabs from the existing activity reader for download protection. The current lexical engine still permits selected tabs. Graph retrieval excludes them. Within each window and privacy partition, nodes reference extracted contexts and keep arrays of topic and intent candidates, explicit project identities, scoped issue tasks and workflow roles. Project and repository names are hypotheses. Only an explicit issue ID in the same repository currently supports a task identity.
- [discovery.js](../../core/autogroup/graph/discovery.js) builds inverted lists for issue, repository, project, topic, concept family, distinctive term and intent. A page nominates up to 12 metadata peers, prioritizing specific identities and rare lists. Lists exceeding 16 are skipped. The graph considers up to 48 informative nodes across partitions in deterministic ID order. The existing provider deduplicates and batches inputs in eights. The graph ranks at most 1,128 in-memory dot products within partitions. Equal scores break by tab ID. Each page can propose an additional semantic neighbour with no common metadata key. The union of nominations can give a node more neighbours than its outgoing budget. Later windows or high IDs may receive metadata-only analysis.
- [relationship-builder.js](../../core/autogroup/graph/relationship-builder.js) evaluates a pair once, keeping all supported types. An edge has canonical numeric endpoints, types, categorical confidence, evidence and explanations. One edge is shared by both adjacency lists. Optional semantic similarity, lexical score and activity gap are null when unavailable. No embeddings are stored on graph nodes. The graph contains sensitive metadata and must remain ephemeral.
- Types are `SAME_TOPIC`, `RELATED_CONCEPT`, `SAME_PROJECT`, `SAME_TASK`, `COMPLEMENTARY_WORKFLOW`, `SAME_BROAD_INTENT`, `CONTRADICTORY` and `UNRELATED`. A high-confidence contradiction can coexist with a shared topic. Contradictions veto positive admission. Broad intent, weak comparison mentions or timing alone never suffice. A reciprocal semantic neighbour or corroborating lexical evidence can support a concept above the cutoff. Cosine never assigns task or project identity. Unclassifiable pairs stay in the candidate set without an invented edge.
- [graph-analysis.js](../../core/autogroup/graph/graph-analysis.js) exposes `analyzeSession(input, provider, options)` returning the graph, candidate keys, positive keys and timing statistics. The provider is optional for metadata-only analysis. For a live snapshot, pass an already session-scoped `tabActivity` map if available. The current storage inspection for AutoGroup omits that map. `background.js` and `core/storage.js` touch it on creation, activation, completion, audio changes and reconciliation. It cannot reliably identify creation, last navigation or dwell time. A gap is descriptive only and has no influence on ranking or admission.

## Method

Each arm receives exactly the same session. Each session gets a fresh provider and shares its cached results between the semantic plan and graph. Model initialization occurs once per process. The existing semantic baseline runs first to avoid graph-induced batch changes. The quantized encoder can vary slightly with backend or batch composition.

1. Lexical retrieval counts distinct pairs actually requested from the lexical scorer.
2. Semantic retrieval unions the lexical comparisons for that plan and the existing semantic evidence pairs, including vetoes. Tracing replays the planner with the same evidence outside the timed region and checks plan equality.
3. Graph retrieval counts the graph's own nominations before classification. Positive edges are also evaluated separately. Graph connectivity never defines a native group. The graph arm reports the exact same validated groups as the semantic baseline and includes analysis cost in its timing.

Pairwise counts are micro-aggregated across sessions. Each unordered pair in a target task is positive. Pair precision is TP / (TP + FP), recall is TP / (TP + FN), F1 is their harmonic mean, and missed rate is FN / (TP + FN). Undefined denominators produce null. For purity and B-cubed, every ungrouped tab is its own cluster on either side. Purity sums the largest target overlap per predicted cluster and divides by tab count. B-cubed averages the intersection size divided by predicted and target cluster sizes per tab respectively, then computes their harmonic mean. False merge rate counts mixed predicted groups among groups with two or more members. Cross-project rate counts different-project predicted pairs among predicted pairs with both project labels known. Explicit singleton groups and ungrouped tabs are separate fractions of all tabs.

Calibration tested k = 1, 2, 3 and floors 0.30, 0.40, 0.50, 0.60. The selection rule first maximizes retrieval F2, giving recall more weight, then positive-edge F1, precision and the stricter floor. It selected k = 1 and 0.40 (retrieval F2 0.7522, edge F1 0.7805). k = 2 at 0.40 had higher edge F1 (0.8636) but lower retrieval F2 (0.7364). These are small-sample choices for analysis.

## Recorded results

On development, lexical, semantic and graph retrieval recovered 7, 16 and 28 of 34 target pairs. Held-out results follow for 29 target pairs. The graph proposed 72 pairs and classified 45 as positive. Only 23 of those positive edges were in the same labelled task. A related concept or shared project can still span different tasks.

| Held-out stage | TP / FP / FN | Precision | Recall | F1 |
| --- | --- | ---: | ---: | ---: |
| Lexical candidates | 8 / 13 / 21 | 38.10% | 27.59% | 32.00% |
| Semantic candidates | 11 / 20 / 18 | 35.48% | 37.93% | 36.67% |
| Graph candidates | 26 / 46 / 3 | 36.11% | 89.66% | 51.49% |
| Graph positive edges | 23 / 22 / 6 | 51.11% | 79.31% | 62.16% |
| Lexical groups | 7 / 10 / 22 | 41.18% | 24.14% | 30.43% |
| Semantic groups, also used with graph | 6 / 4 / 23 | 60.00% | 20.69% | 30.77% |

| Held-out grouping metric | Lexical | Semantic and graph |
| --- | ---: | ---: |
| Purity | 89.06% | 95.31% |
| B-cubed precision / recall / F1 | 88.54 / 75.52 / 81.51% | 94.79 / 73.96 / 83.09% |
| False merges | 60.00% | 37.50% |
| Missed relationships | 75.86% | 79.31% |
| Cross-project merges | 5/11 | 0/4 |
| Explicit singleton rate | 0% | 0% |
| Ungrouped rate | 64.06% | 73.44% |

Mean planning time on these small sessions was 0.69 ms lexical, 2.74 ms semantic and 9.55 ms with graph analysis. High purity is partly due to abstaining. The four labelled semantic project pairs are too few to establish project safety. The experiment demonstrates broader discovery on the examples and no change to final grouping. It cannot establish real-world accuracy.

## Scale

Node 24.15, macOS arm64, local MiniLM-L6 CPU. Each size cycles development pages with numbered titles in a single normal window. These stress inputs are unlabelled. Each value is the median of five runs with fresh provider caches and one initialized model. Initialization took 109 ms separately. Nomination includes list building and vector ranking. Graph CPU includes extraction, node and edge construction. Inference includes all actual model calls for the semantic plan plus graph. Total includes both stages and provider overhead. Independent medians need not sum exactly.

| Tabs | Candidates | Positive / rejected | Unclassified within rejected | Nomination ms | Graph CPU ms | Inference ms | Semantic plan ms | Total ms |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 10 | 12 | 6 / 6 | 0 | 0.62 | 0.77 | 23.65 | 16.73 | 27.15 |
| 25 | 58 | 25 / 33 | 1 | 1.80 | 1.55 | 53.56 | 31.98 | 60.34 |
| 50 | 92 | 39 / 53 | 1 | 4.04 | 2.65 | 83.60 | 34.56 | 95.96 |
| 100 | 333 | 120 / 213 | 125 | 4.74 | 4.96 | 123.57 | 75.66 | 141.76 |

At 100 tabs, 12 of 48 selected graph inputs hit the existing cache. Five additional model batches cost 54.82 ms. The budget leaves 125 pairs without enough evidence for a type. This is a coverage limitation. The timings measure the Node evaluation harness and exclude Chrome operations.

## Packaged extension verification

Both builds passed in fresh headless Chrome for Testing 159.0.8154.112 profiles on macOS arm64. The check blocked external DNS, routed external HTTP and HTTPS through an unavailable proxy and allowed loopback for synthetic pages. The directly inspected workers also had HTTP and HTTPS requests blocked. All observed model, tokenizer and WASM requests used the extension origin. Both packages matched the pinned model assets, installed WASM binary and five graph modules.

- The development diagnostic produced 384 dimensions, a norm of 0.99999984 and related and unrelated cosine scores of 0.738 and 0.080.
- In production, the test explicitly imported `analyzeSession`, `createProvider` and the packaged worker client from the extension page. The synthetic titles “Guest accommodation” and “Hotel booking” on separate domains produced a `RELATED_CONCEPT` edge with zero shared terms and cosine 0.667. A repeat had two cache hits and zero inference calls. Native tab IDs, positions, membership and group metadata were identical before and after analysis. This invocation was confined to the test.
- Separately, the production popup switch grouped only the Redis and cache-invalidation tabs among six local fixtures. The first run opened the offscreen document and the cached repeat did not. Both off operations restored the original layout and preserved a manually created red group. The normal AutoGroup path continues to run independently of the graph.

The closing check passed 129 Node tests, both builds and JavaScript syntax checks. The frozen held-out counts reproduced without retuning. At 100 tabs the repeat measured 4.83 ms for candidate generation and 144.79 ms for the semantic plan plus analysis. Browser checks used synthetic pages on one Chrome version. The Node benchmarks above remain separate from browser timings.

## Next milestone

First expand independently labelled sessions and inspect development errors by type. Next separate contradictory project evidence from genuine cross-project references, then model task identity within each project. Evaluate any proposed flat clusters offline against the current complete-link planner, including manual exclusions and abstention. Consider live integration only after false merges and misses meet explicit user-facing goals.
