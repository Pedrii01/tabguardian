# Bounded semantic discovery evaluation

## What changed

The default planner recovered 15 of 19 target pairs, up from 8. Opt-in page analysis recovered 17, up from 10. Neither arm produced an incorrect pair in these 16 synthetic workspaces. This is a small English-language test of 64 eligible tabs. The fixtures were authored after the discovery rules were set and were not used to tune thresholds. They include both deliberately challenging cases and examples in the product's intended educational browsing domain. They do not estimate real-world precision.

The default mode missed the two links to a paraphrased astronomy video, the sparse-title pair and the debugging pair. Page analysis recovered the latter two. A retrieved pair can still fail independent verification, lose to a competing proposal or fail complete-link clustering. Social platform classification can succeed without semantic candidates.

## How to reproduce

The pre-change source was saved from the clean working tree at `faa91d61c8f80dcaaf8b4ef8df82027a67ce188a`. Run from the updated repository with the local q8 model prepared. The optional argument points to an existing copy of that revision containing `core/` and `package.json`.

```sh
node scripts/sessions/benchmark-discovery.js /path/to/baseline
node scripts/sessions/benchmark-discovery.js
```

Both arms use the same Node CPU runtime, warmed model, [labelled sessions](discovery-held-out.js) and measurement harness. The default planner sees tab metadata. Page analysis receives the same synthetic snapshots in both versions. Each session starts with empty provider caches, then repeats immediately with populated caches. The harness verifies identical cold and warm proposals. Times are a single run in milliseconds, summed across sessions. They exclude model initialization, real content extraction, Chrome messaging and execution. Treat differences in small timings as approximate.

Each proposed group yields all unordered member pairs. TP counts correct pairs, FP counts incorrect pairs, and FN counts missed target pairs. Precision is TP / (TP + FP), recall is TP / (TP + FN), and F1 is 2TP / (2TP + FP + FN). Percentages are micro-averaged in total rows. Undefined ratios display a dash. Cross counts false positives between two labelled projects, Groups counts proposals, and Free counts eligible tabs left ungrouped.

Candidate recall measures access to semantic relationship verification. In default mode Pairs counts unique rule or retrieved pairs evaluated by the relationship classifier with a finite cosine, excluding similarity probes used only to find neighbours. In page analysis it counts unique subject pairs scored for the page verifier, including pairs that later fail the neighbour or evidence gates. Found counts labelled positives among those pairs. Candidate R is Found divided by all labelled positive pairs. Compare each mode to its own baseline. Candidate R does not measure final grouping accuracy. Calls counts actual embedding batches. Hit rate uses provider cache lookups, counted by input in default mode and by unique request per view batch in page analysis.

## Baseline

### Default

| Session | TP | FP | FN | P | R | F1 | Cross | Groups | Free | Found | Pairs | Candidate R | Calls | Hit % | ms | Warm calls | Warm hit % | Warm ms |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| graphics research | 1 | 0 | 0 | 100.0 | 100.0 | 100.0 | 0 | 1 | 2 | 0 | 0 | 0.0 | 0 | — | 6.9 | 0 | — | 0.6 |
| astronomy lecture | 0 | 0 | 3 | — | 0.0 | 0.0 | 0 | 0 | 4 | 0 | 0 | 0.0 | 0 | — | 0.5 | 0 | — | 0.4 |
| engineering maths | 1 | 0 | 0 | 100.0 | 100.0 | 100.0 | 0 | 1 | 2 | 0 | 0 | 0.0 | 0 | — | 0.5 | 0 | — | 0.4 |
| service migration | 0 | 0 | 1 | — | 0.0 | 0.0 | 0 | 0 | 4 | 0 | 0 | 0.0 | 0 | — | 1.7 | 0 | — | 0.4 |
| shared dependency | 1 | 0 | 0 | 100.0 | 100.0 | 100.0 | 0 | 1 | 2 | 1 | 2 | 100.0 | 1 | 0.0 | 8.7 | 0 | 100.0 | 0.6 |
| separate assignments | 1 | 0 | 0 | 100.0 | 100.0 | 100.0 | 0 | 1 | 1 | 1 | 1 | 100.0 | 1 | 0.0 | 5.0 | 0 | 100.0 | 0.6 |
| short titles | 0 | 0 | 1 | — | 0.0 | 0.0 | 0 | 0 | 4 | 0 | 0 | 0.0 | 0 | — | 0.4 | 0 | — | 0.3 |
| economics | 0 | 0 | 1 | — | 0.0 | 0.0 | 0 | 0 | 4 | 0 | 0 | 0.0 | 0 | — | 0.4 | 0 | — | 0.3 |
| confusable lessons | 0 | 0 | 0 | — | — | — | 0 | 0 | 4 | 0 | 0 | — | 0 | — | 0.3 | 0 | — | 0.3 |
| unrelated browsing | 0 | 0 | 0 | — | — | — | 0 | 0 | 5 | 0 | 0 | — | 0 | — | 0.3 | 0 | — | 0.3 |
| public speaking | 0 | 0 | 1 | — | 0.0 | 0.0 | 0 | 0 | 4 | 0 | 0 | 0.0 | 0 | — | 0.3 | 0 | — | 0.3 |
| networking lab | 1 | 0 | 0 | 100.0 | 100.0 | 100.0 | 0 | 1 | 2 | 0 | 0 | 0.0 | 0 | — | 0.4 | 0 | — | 0.4 |
| troubleshooting | 0 | 0 | 1 | — | 0.0 | 0.0 | 0 | 0 | 3 | 0 | 0 | 0.0 | 0 | — | 0.2 | 0 | — | 0.2 |
| different terminology | 0 | 0 | 1 | — | 0.0 | 0.0 | 0 | 0 | 4 | 0 | 0 | 0.0 | 0 | — | 0.3 | 0 | — | 0.3 |
| leisure and platforms | 3 | 0 | 0 | 100.0 | 100.0 | 100.0 | 0 | 1 | 1 | 0 | 0 | 0.0 | 0 | — | 1.1 | 0 | — | 0.3 |
| parallel workspaces | 0 | 0 | 2 | — | 0.0 | 0.0 | 0 | 0 | 5 | 0 | 0 | 0.0 | 0 | — | 0.6 | 0 | — | 0.3 |
| Total | 8 | 0 | 11 | 100.0 | 42.1 | 59.3 | 0 | 6 | 51 | 2 | 3 | 10.5 | 2 | 0.0 | 27.6 | 0 | 100.0 | 6.0 |

### Page analysis

| Session | TP | FP | FN | P | R | F1 | Cross | Groups | Free | Found | Pairs | Candidate R | Calls | Hit % | ms | Warm calls | Warm hit % | Warm ms |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| graphics research | 1 | 0 | 0 | 100.0 | 100.0 | 100.0 | 0 | 1 | 2 | 1 | 6 | 100.0 | 1 | 0.0 | 10.2 | 0 | 100.0 | 1.3 |
| astronomy lecture | 0 | 0 | 3 | — | 0.0 | 0.0 | 0 | 0 | 4 | 3 | 6 | 100.0 | 1 | 0.0 | 6.6 | 0 | 100.0 | 1.0 |
| engineering maths | 1 | 0 | 0 | 100.0 | 100.0 | 100.0 | 0 | 1 | 2 | 1 | 6 | 100.0 | 1 | 0.0 | 5.7 | 0 | 100.0 | 0.8 |
| service migration | 0 | 0 | 1 | — | 0.0 | 0.0 | 0 | 0 | 4 | 0 | 0 | 0.0 | 0 | — | 0.5 | 0 | — | 0.3 |
| shared dependency | 1 | 0 | 0 | 100.0 | 100.0 | 100.0 | 0 | 1 | 2 | 1 | 2 | 100.0 | 2 | 0.0 | 8.4 | 0 | 100.0 | 0.8 |
| separate assignments | 1 | 0 | 0 | 100.0 | 100.0 | 100.0 | 0 | 1 | 1 | 1 | 1 | 100.0 | 2 | 0.0 | 8.0 | 0 | 100.0 | 0.9 |
| short titles | 1 | 0 | 0 | 100.0 | 100.0 | 100.0 | 0 | 1 | 2 | 1 | 6 | 100.0 | 1 | 0.0 | 7.0 | 0 | 100.0 | 0.8 |
| economics | 0 | 0 | 1 | — | 0.0 | 0.0 | 0 | 0 | 4 | 1 | 6 | 100.0 | 1 | 0.0 | 5.0 | 0 | 100.0 | 1.0 |
| confusable lessons | 0 | 0 | 0 | — | — | — | 0 | 0 | 4 | 0 | 6 | — | 1 | 0.0 | 4.9 | 0 | 100.0 | 0.7 |
| unrelated browsing | 0 | 0 | 0 | — | — | — | 0 | 0 | 5 | 0 | 9 | — | 1 | 0.0 | 5.0 | 0 | 100.0 | 0.8 |
| public speaking | 0 | 0 | 1 | — | 0.0 | 0.0 | 0 | 0 | 4 | 1 | 3 | 100.0 | 1 | 0.0 | 3.8 | 0 | 100.0 | 0.7 |
| networking lab | 1 | 0 | 0 | 100.0 | 100.0 | 100.0 | 0 | 1 | 2 | 1 | 6 | 100.0 | 1 | 0.0 | 5.4 | 0 | 100.0 | 0.8 |
| troubleshooting | 1 | 0 | 0 | 100.0 | 100.0 | 100.0 | 0 | 1 | 1 | 1 | 2 | 100.0 | 2 | 0.0 | 11.6 | 0 | 100.0 | 1.1 |
| different terminology | 0 | 0 | 1 | — | 0.0 | 0.0 | 0 | 0 | 4 | 1 | 6 | 100.0 | 1 | 0.0 | 4.9 | 0 | 100.0 | 0.7 |
| leisure and platforms | 3 | 0 | 0 | 100.0 | 100.0 | 100.0 | 0 | 1 | 1 | 3 | 6 | 100.0 | 1 | 0.0 | 3.5 | 0 | 100.0 | 0.7 |
| parallel workspaces | 0 | 0 | 2 | — | 0.0 | 0.0 | 0 | 0 | 5 | 2 | 2 | 100.0 | 2 | 0.0 | 5.6 | 0 | 100.0 | 0.7 |
| Total | 10 | 0 | 9 | 100.0 | 52.6 | 69.0 | 0 | 8 | 47 | 18 | 73 | 94.7 | 19 | 0.0 | 96.0 | 0 | 100.0 | 13.2 |

## Updated

### Default

| Session | TP | FP | FN | P | R | F1 | Cross | Groups | Free | Found | Pairs | Candidate R | Calls | Hit % | ms | Warm calls | Warm hit % | Warm ms |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| graphics research | 1 | 0 | 0 | 100.0 | 100.0 | 100.0 | 0 | 1 | 2 | 1 | 3 | 100.0 | 1 | 0.0 | 16.5 | 0 | 100.0 | 1.3 |
| astronomy lecture | 1 | 0 | 2 | 100.0 | 33.3 | 50.0 | 0 | 1 | 2 | 3 | 3 | 100.0 | 1 | 0.0 | 6.9 | 0 | 100.0 | 0.9 |
| engineering maths | 1 | 0 | 0 | 100.0 | 100.0 | 100.0 | 0 | 1 | 2 | 1 | 1 | 100.0 | 1 | 0.0 | 6.4 | 0 | 100.0 | 0.9 |
| service migration | 1 | 0 | 0 | 100.0 | 100.0 | 100.0 | 0 | 1 | 2 | 1 | 1 | 100.0 | 1 | 0.0 | 7.7 | 0 | 100.0 | 0.8 |
| shared dependency | 1 | 0 | 0 | 100.0 | 100.0 | 100.0 | 0 | 1 | 2 | 1 | 2 | 100.0 | 1 | 0.0 | 6.8 | 0 | 100.0 | 0.6 |
| separate assignments | 1 | 0 | 0 | 100.0 | 100.0 | 100.0 | 0 | 1 | 1 | 1 | 1 | 100.0 | 1 | 0.0 | 4.2 | 0 | 100.0 | 0.5 |
| short titles | 0 | 0 | 1 | — | 0.0 | 0.0 | 0 | 0 | 4 | 0 | 0 | 0.0 | 0 | — | 0.4 | 0 | — | 0.6 |
| economics | 1 | 0 | 0 | 100.0 | 100.0 | 100.0 | 0 | 1 | 2 | 1 | 3 | 100.0 | 1 | 0.0 | 5.0 | 0 | 100.0 | 0.5 |
| confusable lessons | 0 | 0 | 0 | — | — | — | 0 | 0 | 4 | 0 | 2 | — | 1 | 0.0 | 4.5 | 0 | 100.0 | 0.6 |
| unrelated browsing | 0 | 0 | 0 | — | — | — | 0 | 0 | 5 | 0 | 0 | — | 1 | 0.0 | 4.1 | 0 | 100.0 | 0.5 |
| public speaking | 1 | 0 | 0 | 100.0 | 100.0 | 100.0 | 0 | 1 | 2 | 1 | 1 | 100.0 | 1 | 0.0 | 3.8 | 0 | 100.0 | 0.4 |
| networking lab | 1 | 0 | 0 | 100.0 | 100.0 | 100.0 | 0 | 1 | 2 | 1 | 1 | 100.0 | 1 | 0.0 | 6.2 | 0 | 100.0 | 0.6 |
| troubleshooting | 0 | 0 | 1 | — | 0.0 | 0.0 | 0 | 0 | 3 | 1 | 1 | 100.0 | 1 | 0.0 | 4.4 | 0 | 100.0 | 0.4 |
| different terminology | 1 | 0 | 0 | 100.0 | 100.0 | 100.0 | 0 | 1 | 2 | 1 | 1 | 100.0 | 1 | 0.0 | 4.7 | 0 | 100.0 | 0.7 |
| leisure and platforms | 3 | 0 | 0 | 100.0 | 100.0 | 100.0 | 0 | 1 | 1 | 0 | 0 | 0.0 | 0 | — | 1.1 | 0 | — | 0.3 |
| parallel workspaces | 2 | 0 | 0 | 100.0 | 100.0 | 100.0 | 0 | 2 | 1 | 2 | 2 | 100.0 | 2 | 0.0 | 4.7 | 0 | 100.0 | 0.5 |
| Total | 15 | 0 | 4 | 100.0 | 78.9 | 88.2 | 0 | 13 | 37 | 15 | 22 | 78.9 | 15 | 0.0 | 87.4 | 0 | 100.0 | 10.2 |

### Page analysis

| Session | TP | FP | FN | P | R | F1 | Cross | Groups | Free | Found | Pairs | Candidate R | Calls | Hit % | ms | Warm calls | Warm hit % | Warm ms |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| graphics research | 1 | 0 | 0 | 100.0 | 100.0 | 100.0 | 0 | 1 | 2 | 1 | 6 | 100.0 | 1 | 0.0 | 9.9 | 0 | 100.0 | 1.3 |
| astronomy lecture | 1 | 0 | 2 | 100.0 | 33.3 | 50.0 | 0 | 1 | 2 | 3 | 6 | 100.0 | 1 | 0.0 | 6.8 | 0 | 100.0 | 1.2 |
| engineering maths | 1 | 0 | 0 | 100.0 | 100.0 | 100.0 | 0 | 1 | 2 | 1 | 6 | 100.0 | 1 | 0.0 | 5.6 | 0 | 100.0 | 1.0 |
| service migration | 1 | 0 | 0 | 100.0 | 100.0 | 100.0 | 0 | 1 | 2 | 1 | 1 | 100.0 | 1 | 0.0 | 5.8 | 0 | 100.0 | 1.0 |
| shared dependency | 1 | 0 | 0 | 100.0 | 100.0 | 100.0 | 0 | 1 | 2 | 1 | 2 | 100.0 | 2 | 0.0 | 8.2 | 0 | 100.0 | 0.8 |
| separate assignments | 1 | 0 | 0 | 100.0 | 100.0 | 100.0 | 0 | 1 | 1 | 1 | 1 | 100.0 | 2 | 0.0 | 7.3 | 0 | 100.0 | 0.8 |
| short titles | 1 | 0 | 0 | 100.0 | 100.0 | 100.0 | 0 | 1 | 2 | 1 | 6 | 100.0 | 1 | 0.0 | 7.4 | 0 | 100.0 | 0.9 |
| economics | 1 | 0 | 0 | 100.0 | 100.0 | 100.0 | 0 | 1 | 2 | 1 | 6 | 100.0 | 1 | 0.0 | 5.1 | 0 | 100.0 | 0.9 |
| confusable lessons | 0 | 0 | 0 | — | — | — | 0 | 0 | 4 | 0 | 6 | — | 1 | 0.0 | 4.5 | 0 | 100.0 | 0.7 |
| unrelated browsing | 0 | 0 | 0 | — | — | — | 0 | 0 | 5 | 0 | 9 | — | 1 | 0.0 | 5.4 | 0 | 100.0 | 0.8 |
| public speaking | 1 | 0 | 0 | 100.0 | 100.0 | 100.0 | 0 | 1 | 2 | 1 | 3 | 100.0 | 1 | 0.0 | 3.6 | 0 | 100.0 | 0.6 |
| networking lab | 1 | 0 | 0 | 100.0 | 100.0 | 100.0 | 0 | 1 | 2 | 1 | 6 | 100.0 | 1 | 0.0 | 6.3 | 0 | 100.0 | 1.3 |
| troubleshooting | 1 | 0 | 0 | 100.0 | 100.0 | 100.0 | 0 | 1 | 1 | 1 | 2 | 100.0 | 2 | 0.0 | 11.6 | 0 | 100.0 | 0.8 |
| different terminology | 1 | 0 | 0 | 100.0 | 100.0 | 100.0 | 0 | 1 | 2 | 1 | 6 | 100.0 | 1 | 0.0 | 4.9 | 0 | 100.0 | 0.8 |
| leisure and platforms | 3 | 0 | 0 | 100.0 | 100.0 | 100.0 | 0 | 1 | 1 | 3 | 6 | 100.0 | 1 | 0.0 | 4.0 | 0 | 100.0 | 1.1 |
| parallel workspaces | 2 | 0 | 0 | 100.0 | 100.0 | 100.0 | 0 | 2 | 1 | 2 | 2 | 100.0 | 2 | 0.0 | 4.8 | 0 | 100.0 | 0.8 |
| Total | 17 | 0 | 2 | 100.0 | 89.5 | 94.4 | 0 | 15 | 33 | 19 | 74 | 100.0 | 20 | 0.0 | 101.1 | 0 | 100.0 | 14.9 |

## Packaged Chrome

`CHROME_BIN=/path/to/chrome node scripts/smoke-subject.js --graph` ran against the packaged production extension in a disposable headless Chrome for Testing profile, with external DNS blocked. The graph check runs separately as a read-only diagnostic. The same command with `--dev` checked the development collector. Each pair below ran in its own native operation using controlled loopback pages. The test observed the private model response, queried native Chrome groups, undid the operation and repeated it with cached inputs.

| Group | WASM cosine | First switch on (ms) | Cached switch on (ms) |
|---|---:|---:|---:|
| Regression | 0.72994 | 389 | 10 |
| Kubernetes | 0.83202 | 407 | 13 |
| Caching | 0.41987 | 385 | 9 |
| Neural network | 0.59671 | 373 | 8 |

Each first operation received two 384-dimensional vectors. No repeat invoked inference. The 100-record synthetic planner workload in Chrome used 48 inputs, six batches and 134 retained neighbours in 669 ms. The repeat took 12 ms with 48 hits. This workload measures the packaged planner and WASM worker on metadata records. It does not open 100 live web pages. Native tests separately exercised multiple windows, singleton abstention, repeat, ownership preservation, undo and restart. No external extension requests were observed.

For future changes treat these sessions as regressions and collect new independent workspaces for the next evaluation.
