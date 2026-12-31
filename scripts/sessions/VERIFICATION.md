# Milestone B · General relationship verification

Page analysis recovered 49 of the original 52 rejected positive neighbours in local Node inference. Of those, 48 reached a group. Packaged Chrome recovered and grouped 50. Default mode still misses many pairs with different vocabulary.

## What changed

The old discovery verifier required either two exact subject words, a single word with educational cues on both sides plus cosine ≥0.58 and a complementary or focused resource, or complementary roles with long words and distinct mutual first place. A fixed token-position test rejected rival modifiers. The optional heading path required two common heading terms or one plus common prose, then a role cue. Even independently accepted pairs could fragment if their anchors differed.

- Retrieval still uses the same local model, eligible pool, 48-page budget, union of four nearest neighbours and 0.40 floor. Each neighbour now carries reciprocal rank information and the smaller of the two leads over the best alternative. Missing alternatives contribute zero margin.
- The shared verifier filters resource terms, compares lightly normalised original titles and optional headings, and counts independent prose overlap. It ignores URL tokens and synthetic encoder aliases. Specificity uses coverage of the shorter subject and up to two shared terms. Representation quality approximates informative term count and length. These are heuristics, not calibrated probabilities.
- The score adds half the cosine, up to 0.10 for quality, 0.12 for coverage, 0.16 for overlap, 0.10 for independent field support, 0.04 for reciprocal top four, 0.05 for mutual first and ±0.06 for relative margin. Complementary roles contribute 0.035. Competing terms cost 0.07 or 0.14. Compact rival names can veto a match. Shared terms require 0.57 overall, with a 0.60 cosine floor for competing interpretations. A repeated URL term cannot by itself reverse a detected conflict.
- With disjoint subject labels, require mutual first place, cosine below 0.999 and score ≥0.45 plus shared substantive prose or complementary roles. The role path retains cosine ≥0.48 and a lead ≥0.08 when alternatives exist. This path remains sensitive to role labels. Specialized known-topic, workflow, repository and project checks keep precedence. Content-derived labels are hashed and displayed as **Related pages**.
- Only isolated complete sets of three or more newly verified pages can reconcile different anchors. Every member needs exactly the same closed neighbourhood with all edges independently accepted. The strongest pair supplies a name, ties use context ID, and alternative names still undergo group collision checks. The semantic pass gets priority for these sets. No absent edge is added. Lexical ambiguity, user protections, complete-link scoring, execution, rollback and undo remain in place.

## Measurement

The original 158-tab audit is frozen as development data. Its ten windows contain 70 positive and 1,104 negative within-window pairs. A separate synthetic check created after freezing the verifier has 100 tabs across ten sessions, 40 positives and 410 negatives. It tests paraphrases, triples, shared-word collisions, separate repositories and distractors. Its page headings deliberately provide strong clues, including repeated headings for paraphrases. It is a limited validation set created for this task, without independent human annotation or guarantees of model novelty. Neither set measures live page extraction quality.

The baseline came from a snapshot of the actual uncommitted working tree before Milestone B. Both planners used identical local q8 inputs, candidate sets and cosine scores within each runtime. No labels were changed. Every unordered pair in a proposed group counts as predicted. Only a shared nonempty task label is positive. Broad Learning groups count against strict subject precision. Precision is TP/(TP+FP), recall TP/positives, F1 their harmonic mean and FPR FP/negatives. Retrieval is positive neighbours/positives. Survival counts retrieved positives carrying an accepted context ID divided by retrieved positives. Lexical and intent passes can propose a pair outside that set. Triples count exact three-member groups out of ten.

## Local Node results

Labels append alternating explanation/tutorial suffixes where absent. URLs append descriptive slugs outside GitHub. Both transformations use default mode. Percentages are micro-averaged.

### Frozen audit

| Mode | TP | FP | FN | Precision % | Recall % | F1 % | FPR % | Retrieval % | Survival % | Triples |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| default before | 8 | 10 | 62 | 44.4 | 11.4 | 18.2 | 0.9 | 57.1 | 20.0 | 0 |
| default after | 24 | 10 | 46 | 70.6 | 34.3 | 46.2 | 0.9 | 57.1 | 60.0 | 0 |
| page before | 12 | 10 | 58 | 54.5 | 17.1 | 26.1 | 0.9 | 91.4 | 18.8 | 0 |
| page after | 60 | 10 | 10 | 85.7 | 85.7 | 85.7 | 0.9 | 91.4 | 95.3 | 8 |
| labels before | 23 | 12 | 47 | 65.7 | 32.9 | 43.8 | 1.1 | 62.9 | 52.3 | 0 |
| labels after | 30 | 11 | 40 | 73.2 | 42.9 | 54.1 | 1.0 | 62.9 | 68.2 | 0 |
| urls before | 18 | 17 | 52 | 51.4 | 25.7 | 34.3 | 1.5 | 57.1 | 20.0 | 0 |
| urls after | 23 | 11 | 47 | 67.6 | 32.9 | 44.2 | 1.0 | 57.1 | 60.0 | 0 |

Grouped positive pairs before → after. Each audit domain has one platform FP in both modes. Validation has zero FPs under original wording.

| Domain or relationship | Positive pairs | Default | Page analysis |
|---|---:|---:|---:|
| Science | 7 | 1 → 2 | 1 → 7 |
| Mathematics | 7 | 1 → 3 | 1 → 6 |
| Programming | 7 | 0 → 2 | 0 → 6 |
| Databases | 7 | 1 → 2 | 1 → 7 |
| Operating systems | 7 | 0 → 3 | 0 → 5 |
| Networking | 7 | 1 → 3 | 2 → 7 |
| Business | 7 | 2 → 3 | 3 → 5 |
| Economics | 7 | 0 → 2 | 0 → 4 |
| History | 7 | 2 → 2 | 3 → 7 |
| Biology | 7 | 0 → 2 | 1 → 6 |
| alias | 10 | 0 → 0 | 0 → 6 |
| complement | 10 | 0 → 0 | 0 → 9 |
| depth | 10 | 2 → 10 | 2 → 10 |
| practical | 10 | 0 → 4 | 4 → 9 |
| triple | 30 | 6 → 10 | 6 → 26 |

### Separate validation

| Mode | TP | FP | FN | Precision % | Recall % | F1 % | FPR % | Retrieval % | Survival % | Triples |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| default before | 14 | 0 | 26 | 100.0 | 35.0 | 51.9 | 0.0 | 85.0 | 38.2 | 4 |
| default after | 20 | 0 | 20 | 100.0 | 50.0 | 66.7 | 0.0 | 85.0 | 73.5 | 5 |
| page before | 14 | 0 | 26 | 100.0 | 35.0 | 51.9 | 0.0 | 97.5 | 33.3 | 4 |
| page after | 33 | 0 | 7 | 100.0 | 82.5 | 90.4 | 0.0 | 97.5 | 92.3 | 7 |
| labels before | 22 | 0 | 18 | 100.0 | 55.0 | 71.0 | 0.0 | 85.0 | 76.5 | 5 |
| labels after | 22 | 1 | 18 | 95.7 | 55.0 | 69.8 | 0.2 | 85.0 | 79.4 | 5 |
| urls before | 21 | 7 | 19 | 75.0 | 52.5 | 61.8 | 1.7 | 85.0 | 38.2 | 4 |
| urls after | 19 | 1 | 21 | 95.0 | 47.5 | 63.3 | 0.2 | 85.0 | 73.5 | 5 |

Grouped positive pairs before → after. Each audit domain has one platform FP in both modes. Validation has zero FPs under original wording.

| Domain or relationship | Positive pairs | Default | Page analysis |
|---|---:|---:|---:|
| Astronomy | 4 | 0 → 1 | 0 → 2 |
| Geometry | 4 | 0 → 1 | 0 → 4 |
| Languages | 4 | 3 → 3 | 3 → 4 |
| Storage | 4 | 1 → 3 | 1 → 4 |
| Hardware | 4 | 1 → 1 | 1 → 2 |
| Telecom | 4 | 3 → 3 | 3 → 4 |
| Accounting | 4 | 3 → 3 | 3 → 4 |
| Trade | 4 | 0 → 1 | 0 → 3 |
| Archaeology | 4 | 3 → 3 | 3 → 4 |
| Botany | 4 | 0 → 1 | 0 → 2 |
| alias | 10 | 0 → 0 | 0 → 9 |
| triple | 30 | 14 → 20 | 14 → 24 |

## Error analysis

- On the original wording, default improved in nine audit domains and page analysis in all ten. Neither mode lost a previously grouped positive. Of 64 positive page neighbours, 12 originally survived and 61 now survive. Among the original 52 misses, 49 now verify and 48 reach a group. Operating systems lost one accepted edge because a second required edge was weak. Business and biology each retained an unverified alias pair. Six positives were outside retrieval, including three in economics.
- Default still misses all audit aliases and complementary resources. Thirty positive pairs never reach verification and another sixteen fail there. Default completes no audit triple. Optional page fields explain much of the improvement. The second set also improves across several domains but still misses an astronomy triple through competing interpretations, a hardware triple through mixed identities and a botany triple through weak evidence.
- All ten original audit FPs in both modes are broad course-platform matches, outside positive semantic verification. There are zero grouped cross-project FPs across four audit and ten validation project pairs in each condition. The separate default check also has six pre-existing positive rule edges between hardware pages and repository pages that never reach a final group. These are distinct from grouping two different repositories.
- In Node, labelled audit FPs change from ten platform, one word collision and one other to ten platform and one other (large numbers vs prime numbers). URL FPs change from ten platform plus seven collisions to ten plus one (packet switching vs consumer switching costs). Neither residual non-platform FP had a retrieved edge. The URL variant loses one previously correct programming pair.
- Separate validation with added labels introduces one FP. Sheet music and piano chords at cosine 0.529 gained complementary roles and qualified as neighbours despite different task labels. Three previously grouped positives were lost and three gained. URL FPs drop from four collisions and three other errors to one collision (join ordering vs grocery ordering), with four lost positives and two gained. These cases show residual role sensitivity and lexical collisions. No adjustments were made after validation.
- Relative to original titles, audit label changes flip 17 → 7 pair decisions in all sessions, or 12 → 3 within the seven sessions with identical encoder batches. Descriptive URLs flip 21 → 4 across all ten with unchanged batches. On separate validation the corresponding changes are 8 → 3 and 14 → 2, both across ten unchanged batches. A controlled test also holds cosine at 1 and varies only corroborating headings. The unrelated pair abstains.

## Packaged Chrome

The original audit harness ran the same sessions in production Chrome for Testing with local extension inference and external DNS disabled. It calls the packaged planners with synthetic snapshots. An independent native smoke run covers group creation, manual preservation, repeated runs, undo and restart. No external extension requests were observed. Chrome and Node results are reported separately because local inference scores can differ.

| Chrome mode | TP before → after | FP before → after | Positive neighbours | Complete triples before → after |
|---|---:|---:|---:|---:|
| Default | 8 → 24 | 10 → 10 | 41 | 0 → 0 |
| Page analysis | 12 → 62 | 10 → 10 | 64 | 0 → 9 |
| Added labels | 23 → 30 | 13 → 11 | 45 | 0 → 0 |
| Descriptive URLs | 18 → 23 | 17 → 11 | 41 | 0 → 0 |
| Heading replaced with title | 8 → 27 | 10 → 10 | 44 | 0 → 0 |

Page precision reached 86.1%, recall 88.6%, F1 87.3% and verification survival 96.9%. Chrome preserved the 12 previously accepted pairs and recovered 50 more. Removing the informative headings sharply reduces recall. This is a material limitation for sparse or inaccessible pages.

## Cost and reproduction

Single paired Node runs in milliseconds summed across ten sessions per condition, after model warmup. Cold means empty provider cache. Each immediate repeat reproduced the same plan with zero additional inference. Treat small differences as timings from one machine, without statistical significance.

| Set and mode | Batches / texts unchanged | Cold before → after | Cached before → after |
|---|---:|---:|---:|
| Audit default | 20 / 148 | 227 → 234 | 24 → 24 |
| Audit page | 20 / 147 | 318 → 320 | 36 → 38 |
| Validation default | 19 / 89 | 134 → 128 | 17 → 15 |
| Validation page | 10 / 79 | 176 → 187 | 21 → 25 |

With local model assets already available, run from the repository root. Each command writes detailed synthetic inputs and pair records to stdout and summaries to stderr. Supply the path of a preserved pre-change working tree instead of the dot to run its planner. The earlier working tree included uncommitted changes, so HEAD alone does not reproduce that baseline.

```sh
node scripts/sessions/benchmark-verification.js . audit
node scripts/sessions/benchmark-verification.js . validation
node scripts/sessions/check-discovery.js
node --test
npm run build:dev
npm run build
node scripts/smoke-subject.js --graph
```

The browser smoke script requires a compatible Chrome binary. The original temporary browser benchmark harness is separate from the checked-in Node runner. Future changes should use new blinded sessions with realistic sparse, conflicting and multilingual headings. Treat both published sets as development evidence going forward.
