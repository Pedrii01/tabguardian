import { pairKey } from "../../core/autogroup/semantic/task-context.js";

function partition(ids, clusters) {
  const owner = new Map();
  for (const members of clusters) {
    if (!members.length) throw new Error("Empty cluster");
    for (const id of members) {
      if (!ids.has(id) || owner.has(id)) throw new Error("Unknown or repeated tab");
      owner.set(id, members);
    }
  }
  for (const id of ids) if (!owner.has(id)) owner.set(id, [id]);
  return owner;
}

export function pairsOf(groups) {
  const pairs = new Set();
  for (const members of groups) {
    members.forEach((a, i) => {
      for (let j = 0; j < i; j++) pairs.add(pairKey(a, members[j]));
    });
  }
  return pairs;
}

function pairCounts(expected, actual) {
  let tp = 0;
  for (const key of actual) if (expected.has(key)) tp++;
  return { tp, fp: actual.size - tp, fn: expected.size - tp };
}

function scores({ tp, fp, fn }) {
  return { tp, fp, fn, precision: ratio(tp, tp + fp), recall: ratio(tp, tp + fn),
    f1: ratio(2 * tp, 2 * tp + fp + fn) };
}

const ratio = (n, d) => d ? n / d : null;
function add(target, counts) {
  for (const [name, value] of Object.entries(counts)) target[name] = (target[name] ?? 0) + value;
}

// Accumulate within sessions. Reused Chrome IDs in another session can
// never count as shared members. Unknown project labels are unscored.
export function evaluate(records) {
  const pairs = {}, retrieval = {}, accepted = {};
  let n = 0, pure = 0, bp = 0, br = 0, mixed = 0, multi = 0;
  let cross = 0, labelled = 0, singletons = 0, ungrouped = 0;
  for (const { sample, groups, candidates, positive } of records) {
    const ids = new Set(sample.input.tabs.map((tab) => tab.id));
    const truth = partition(ids, sample.truth);
    const prediction = partition(ids, groups);
    const expected = pairsOf(sample.truth);
    const actual = pairsOf(groups);
    add(pairs, pairCounts(expected, actual));
    add(retrieval, pairCounts(expected, candidates));
    if (positive) add(accepted, pairCounts(expected, positive));
    n += ids.size;
    ungrouped += ids.size - groups.reduce((count, group) => count + group.length, 0);
    singletons += groups.filter((group) => group.length === 1).length;
    for (const members of new Set(prediction.values())) {
      const overlap = new Map();
      for (const id of members) {
        const target = truth.get(id);
        overlap.set(target, (overlap.get(target) ?? 0) + 1);
      }
      pure += Math.max(...overlap.values());
      if (members.length > 1) multi++;
      if (overlap.size > 1) mixed++;
      for (const [target, count] of overlap) {
        bp += count * count / members.length;
        br += count * count / target.length;
      }
    }
    for (const key of actual) {
      const [a, b] = key.split("/").map((id) => sample.projects.get(Number(id)));
      if (!a || !b) continue;
      labelled++;
      if (a !== b) cross++;
    }
  }
  if (!n) throw new Error("No observations");
  return { tabs: n, sessions: records.length, pairwise: scores(pairs), retrieval: scores(retrieval),
    positiveEdges: accepted.tp === undefined ? null : scores(accepted),
    purity: pure / n, bcubed: { precision: bp / n, recall: br / n, f1: 2 * bp * br / (bp + br) / n },
    falseMergeRate: ratio(mixed, multi), missedRate: ratio(pairs.fn, pairs.tp + pairs.fn),
    crossProjectRate: ratio(cross, labelled), crossProjectPairs: cross, knownProjectPairs: labelled,
    singletonRate: singletons / n, ungroupedRate: ungrouped / n };
}
