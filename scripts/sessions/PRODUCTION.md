# AutoGroup planner holdout

These ten synthetic sessions contain 31 eligible tabs and 12 labelled positive pairs. The fixtures were written after the grouping changes. They exercise known problem classes with new examples. They are small, deliberately selected and English-language. They cannot estimate accuracy on real browsing histories.

Run `node scripts/sessions/benchmark-production.js` with the local model prepared. Pass a checkout path as the first argument to load its planner modules. The before run used a saved copy of the working tree's core directory from immediately before this change, including uncommitted work. It is not equivalent to HEAD. Both runs used the same local q8 MiniLM runtime, inputs and labels. The saved baseline is temporary. The optional page analysis mode receives synthetic page snapshots. Default mode sees tab metadata. Neither arm uses graph edges or runs native grouping.

Each proposed group contributes all unordered member pairs. TP counts labelled pairs recovered, FP counts other proposed pairs and FN counts missed labelled pairs. Precision is TP / (TP + FP), recall is TP / (TP + FN) and F1 is 2TP / (2TP + FP + FN). Totals pool pairs. A dash marks an undefined ratio. Cross counts false positives between two distinct labelled projects. It cannot catch missing identities or distinct issues in one project. Free counts unassigned eligible tabs before attempting content reads, including singletons and unavailable pages. Window labels require a local pair.

## Before

### Default

| Scenario | TP | FP | FN | P % | R % | F1 % | Cross | Groups | Free |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| runtime | 0 | 0 | 3 | — | 0.0 | 0.0 | 0 | 0 | 3 |
| different-work | 0 | 3 | 0 | 0.0 | — | 0.0 | 0 | 1 | 0 |
| projects | 1 | 2 | 0 | 33.3 | 100.0 | 50.0 | 0 | 1 | 1 |
| implementation | 1 | 0 | 0 | 100.0 | 100.0 | 100.0 | 0 | 1 | 1 |
| debug | 1 | 0 | 2 | 100.0 | 33.3 | 50.0 | 0 | 1 | 1 |
| boilerplate | 0 | 0 | 0 | — | — | — | 0 | 0 | 3 |
| paraphrase | 0 | 0 | 1 | — | 0.0 | 0.0 | 0 | 0 | 3 |
| sections | 0 | 1 | 0 | 0.0 | — | 0.0 | 0 | 1 | 0 |
| windows | 2 | 0 | 0 | 100.0 | 100.0 | 100.0 | 0 | 2 | 1 |
| missing | 0 | 0 | 1 | — | 0.0 | 0.0 | 0 | 0 | 2 |
| Total | 5 | 6 | 7 | 45.5 | 41.7 | 43.5 | 0 | 7 | 15 |

### Page analysis

| Scenario | TP | FP | FN | P % | R % | F1 % | Cross | Groups | Free |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| runtime | 0 | 0 | 3 | — | 0.0 | 0.0 | 0 | 0 | 3 |
| different-work | 0 | 1 | 0 | 0.0 | — | 0.0 | 0 | 1 | 1 |
| projects | 1 | 0 | 0 | 100.0 | 100.0 | 100.0 | 0 | 1 | 2 |
| implementation | 0 | 0 | 1 | — | 0.0 | 0.0 | 0 | 0 | 3 |
| debug | 1 | 0 | 2 | 100.0 | 33.3 | 50.0 | 0 | 1 | 1 |
| boilerplate | 0 | 0 | 0 | — | — | — | 0 | 0 | 3 |
| paraphrase | 0 | 0 | 1 | — | 0.0 | 0.0 | 0 | 0 | 3 |
| sections | 0 | 1 | 0 | 0.0 | — | 0.0 | 0 | 1 | 0 |
| windows | 2 | 0 | 0 | 100.0 | 100.0 | 100.0 | 0 | 2 | 1 |
| missing | 0 | 0 | 1 | — | 0.0 | 0.0 | 0 | 0 | 2 |
| Total | 4 | 2 | 8 | 66.7 | 33.3 | 44.4 | 0 | 6 | 19 |

## After

### Default

| Scenario | TP | FP | FN | P % | R % | F1 % | Cross | Groups | Free |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| runtime | 3 | 0 | 0 | 100.0 | 100.0 | 100.0 | 0 | 1 | 0 |
| different-work | 0 | 0 | 0 | — | — | — | 0 | 0 | 3 |
| projects | 1 | 0 | 0 | 100.0 | 100.0 | 100.0 | 0 | 1 | 2 |
| implementation | 0 | 0 | 1 | — | 0.0 | 0.0 | 0 | 0 | 3 |
| debug | 0 | 0 | 3 | — | 0.0 | 0.0 | 0 | 0 | 3 |
| boilerplate | 0 | 0 | 0 | — | — | — | 0 | 0 | 3 |
| paraphrase | 0 | 0 | 1 | — | 0.0 | 0.0 | 0 | 0 | 3 |
| sections | 0 | 1 | 0 | 0.0 | — | 0.0 | 0 | 1 | 0 |
| windows | 2 | 0 | 0 | 100.0 | 100.0 | 100.0 | 0 | 2 | 1 |
| missing | 0 | 0 | 1 | — | 0.0 | 0.0 | 0 | 0 | 2 |
| Total | 6 | 1 | 6 | 85.7 | 50.0 | 63.2 | 0 | 5 | 20 |

### Page analysis

| Scenario | TP | FP | FN | P % | R % | F1 % | Cross | Groups | Free |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| runtime | 3 | 0 | 0 | 100.0 | 100.0 | 100.0 | 0 | 1 | 0 |
| different-work | 0 | 0 | 0 | — | — | — | 0 | 0 | 3 |
| projects | 1 | 0 | 0 | 100.0 | 100.0 | 100.0 | 0 | 1 | 2 |
| implementation | 1 | 0 | 0 | 100.0 | 100.0 | 100.0 | 0 | 1 | 1 |
| debug | 3 | 0 | 0 | 100.0 | 100.0 | 100.0 | 0 | 1 | 0 |
| boilerplate | 0 | 0 | 0 | — | — | — | 0 | 0 | 3 |
| paraphrase | 0 | 0 | 1 | — | 0.0 | 0.0 | 0 | 0 | 3 |
| sections | 0 | 0 | 0 | — | — | — | 0 | 0 | 2 |
| windows | 2 | 0 | 0 | 100.0 | 100.0 | 100.0 | 0 | 2 | 1 |
| missing | 0 | 0 | 1 | — | 0.0 | 0.0 | 0 | 0 | 2 |
| Total | 10 | 0 | 2 | 100.0 | 83.3 | 90.9 | 0 | 6 | 17 |

## Interpretation

- Both modes gained three Node.js pairs. Neither combined the Kubernetes lesson, deployment and hiring pages. The default mode also stopped grouping distinct issues in one repository.
- Default mode lost one implementation pair and one debugging pair. It now refuses an issue-to-unscoped match without verified supporting evidence. It still combined unrelated Docker documentation sections based on their common title.
- Page analysis recovered the PostgreSQL implementation and guide, grouped all three debugging sources and separated the two Docker sections. Its perfect precision covers just ten predictions.
- Both modes missed the sourdough paraphrase and the missing-context pair. Neither created a boilerplate group. Both proposed two separate window-local groups and left the third window's singleton alone.
- The same fixtures should be treated as regression examples for future development. Use new independent sessions for the next quality estimate.
