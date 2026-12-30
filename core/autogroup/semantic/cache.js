// One bounded, volatile LRU per provider. No persistent browsing history.
// Exact model input is part of the key. A newly navigated tab cannot inherit
// its former vector merely because Chrome retained its ID.
export function createCache(capacity = 128) {
  if (!Number.isSafeInteger(capacity) || capacity < 1) throw new RangeError("Invalid capacity.");
  const items = new Map();
  return {
    get(key) {
      const value = items.get(key);
      if (value) {
        items.delete(key);
        items.set(key, value);
      }
      return value;
    },
    set(key, value) {
      items.delete(key);
      items.set(key, value);
      if (items.size > capacity) items.delete(items.keys().next().value);
    },
  };
}
