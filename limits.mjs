// Tiny in-memory sliding-window rate limiter (per key).
const buckets = new Map();

export function hit(key, max, windowMs) {
  const now = Date.now();
  const arr = (buckets.get(key) ?? []).filter((t) => now - t < windowMs);
  if (arr.length >= max) {
    buckets.set(key, arr);
    return false;
  }
  arr.push(now);
  buckets.set(key, arr);
  return true;
}

export function peek(key, windowMs) {
  const now = Date.now();
  return (buckets.get(key) ?? []).filter((t) => now - t < windowMs).length;
}

setInterval(() => {
  const now = Date.now();
  for (const [k, arr] of buckets) {
    const fresh = arr.filter((t) => now - t < 3_600_000);
    if (fresh.length) buckets.set(k, fresh);
    else buckets.delete(k);
  }
}, 60_000).unref();
