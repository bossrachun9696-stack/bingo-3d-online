/**
 * Elementary-school math problem generator for BINGO 3D (answers strictly 1..75).
 * ES Module for Cloudflare Workers.
 */

function randInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function shuffle(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function tryAdd(target) {
  if (target < 2) return null;
  const minA = Math.max(1, Math.floor(target * 0.2));
  const maxA = Math.min(target - 1, Math.ceil(target * 0.8));
  const a = randInt(minA, Math.max(minA, maxA));
  const b = target - a;
  if (a + b !== target || a < 1 || b < 1) return null;
  return { expression: `${a} + ${b}`, answer: target, op: '+' };
}

function trySub(target) {
  const maxB = Math.min(35, 99 - target);
  if (maxB < 2) {
    const fallbackB = Math.min(24, 99 - target);
    if (fallbackB < 1) return null;
    const b = randInt(1, fallbackB);
    return { expression: `${target + b} − ${b}`, answer: target, op: '−' };
  }
  const b = randInt(2, maxB);
  return { expression: `${target + b} − ${b}`, answer: target, op: '−' };
}

function tryMul(target) {
  const pairs = [];
  for (let a = 2; a <= 12; a++) {
    if (target % a === 0) {
      const b = target / a;
      if (b >= 2 && b <= 12) pairs.push([a, b]);
    }
  }
  if (pairs.length === 0) return null;
  const [a, b] = pairs[randInt(0, pairs.length - 1)];
  return { expression: `${a} × ${b}`, answer: target, op: '×' };
}

function tryDiv(target) {
  const divisors = [];
  for (let d = 2; d <= 12; d++) {
    if (target * d <= 120) divisors.push(d);
  }
  if (divisors.length === 0) return null;
  const preferred = target >= 15 ? divisors.filter((d) => d <= 6) : divisors;
  const pool = preferred.length > 0 ? preferred : divisors;
  const d = pool[randInt(0, pool.length - 1)];
  return { expression: `${target * d} ÷ ${d}`, answer: target, op: '÷' };
}

const OP_HANDLERS = { '+': tryAdd, '−': trySub, '×': tryMul, '÷': tryDiv };

export function generateMathProblem(target, difficulty = 'all', lastOp = null, turnIndex = 0) {
  const allOps = difficulty === 'easy' ? ['+', '−'] : ['+', '−', '×', '÷'];
  const rotated = [];
  for (let i = 0; i < allOps.length; i++) {
    rotated.push(allOps[(turnIndex + i) % allOps.length]);
  }
  const ordered = [
    ...rotated.filter((op) => op !== lastOp),
    ...(lastOp && allOps.includes(lastOp) ? [lastOp] : []),
  ];
  const candidates = ordered.length > 2
    ? [ordered[0], ...shuffle(ordered.slice(1, -1)), ordered[ordered.length - 1]]
    : ordered;

  for (const op of candidates) {
    const result = OP_HANDLERS[op](target);
    if (result) return result;
  }
  return trySub(target) || { expression: `${target + 5} − 5`, answer: target, op: '−' };
}
