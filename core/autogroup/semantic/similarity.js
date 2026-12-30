import { dimensions } from "./configuration.js";

export function normalize(values) {
  if ((!Array.isArray(values) && !(values instanceof Float32Array)) ||
      values.length !== dimensions || !values.every(Number.isFinite)) throw new Error("Invalid embedding.");
  const length = Math.hypot(...values);
  if (!Number.isFinite(length) || length === 0) throw new Error("Invalid embedding norm.");
  return Float32Array.from(values, (x) => x / length);
}

// Cosine measures direction, not probability. Reject invalid inputs rather
// than treating a malformed vector as evidence against a relationship.
export function cosine(a, b) {
  return dot(normalize(a), normalize(b));
}

// Prepare each validated vector once per scoring session. Keep the same
// normalization and multiplication order as cosine(), including rounding.
export function pairScorer(vectors) {
  const units = new Map();
  function unit(id) {
    if (!units.has(id)) units.set(id, normalize(vectors.get(id)));
    return units.get(id);
  }
  return (a, b) => dot(unit(a), unit(b));
}

function dot(left, right) {
  let dot = 0;
  for (let i = 0; i < dimensions; i++) dot += left[i] * right[i];
  return Math.max(-1, Math.min(1, dot));
}
