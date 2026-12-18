// Seeded PRNG for the fuzz tests. Pure integer arithmetic (Math.imul, >>>, |, +):
// identical bit-for-bit on every Node version and every platform. No Math.random.
// mulberry32 is a small, well-known 32-bit PRNG with good distribution for test use.

/** Returns a function that yields floats in [0, 1). Same seed -> same sequence. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
