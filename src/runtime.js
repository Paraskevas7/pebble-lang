'use strict';
// Values and operations shared by the tree-walking interpreter and the bytecode VM,
// so both engines give exactly the same results and error messages.

class PFunction {
  // body is whatever the engine needs to run the function (a syntax node or a compiled proto).
  constructor(name, params, body, closure) { this.name = name; this.params = params; this.body = body; this.closure = closure; }
}

class Builtin {
  constructor(name, arity, fn) { this.name = name; this.arity = arity; this.fn = fn; } // arity: number or [min, max]
}

/** A scope: a map of variables plus a link to the enclosing scope. */
class Env {
  constructor(parent = null) { this.vars = new Map(); this.parent = parent; }
  find(name) { for (let e = this; e; e = e.parent) if (e.vars.has(name)) return e; return null; }
}

function typeOf(v) {
  if (v === null) return 'null';
  if (Array.isArray(v)) return 'list';
  if (v instanceof PFunction || v instanceof Builtin) return 'function';
  return typeof v; // number, string, boolean
}

function show(v, nested = false) {
  if (v === null) return 'null';
  if (typeof v === 'string') return nested ? JSON.stringify(v) : v;
  if (Array.isArray(v)) return '[' + v.map((x) => show(x, true)).join(', ') + ']';
  if (v instanceof PFunction) return `<fn ${v.name || 'anonymous'}>`;
  if (v instanceof Builtin) return `<builtin ${v.name}>`;
  return String(v);
}

function equal(a, b) {
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => equal(x, b[i]));
  return a === b;
}

const truthy = (v) => v !== false && v !== null;

/** Applies a binary operator. `err(message)` must return the error to throw. */
function applyBinary(op, a, b, err) {
  if (op === '==') return equal(a, b);
  if (op === '!=') return !equal(a, b);
  if (op === '+') {
    if (typeof a === 'number' && typeof b === 'number') return a + b;
    if (Array.isArray(a) && Array.isArray(b)) return a.concat(b);
    if (typeof a === 'string' || typeof b === 'string') return show(a) + show(b);
    throw err(`cannot add ${typeOf(a)} and ${typeOf(b)}`);
  }
  if (op === '<' || op === '<=' || op === '>' || op === '>=') {
    const ok = (typeof a === 'number' && typeof b === 'number') || (typeof a === 'string' && typeof b === 'string');
    if (!ok) throw err(`cannot compare ${typeOf(a)} with ${typeOf(b)}`);
    return op === '<' ? a < b : op === '<=' ? a <= b : op === '>' ? a > b : a >= b;
  }
  if (typeof a !== 'number' || typeof b !== 'number') throw err(`'${op}' needs two numbers but got ${typeOf(a)} and ${typeOf(b)}`);
  if (op === '-') return a - b;
  if (op === '*') return a * b;
  if ((op === '/' || op === '%') && b === 0) throw err('division by zero');
  return op === '/' ? a / b : a % b;
}

/** Checks that obj[idx] is a valid read. `err(message)` must return the error to throw. */
function checkIndex(obj, idx, err) {
  if (!Array.isArray(obj) && typeof obj !== 'string') throw err(`cannot index into ${typeOf(obj)}`);
  if (typeof idx !== 'number' || !Number.isInteger(idx)) throw err('an index must be a whole number');
  if (idx < 0 || idx >= obj.length) throw err(`index ${idx} is out of range (length ${obj.length})`);
}

/** Returns an error message if the argument count does not fit the builtin, otherwise null. */
function builtinArityError(f, argc) {
  const [min, max] = Array.isArray(f.arity) ? f.arity : [f.arity, f.arity];
  if (argc >= min && argc <= max) return null;
  const want = min === max ? min : `${min} to ${max === Infinity ? 'any number of' : max}`;
  return `${f.name} expects ${want} argument(s) but got ${argc}`;
}

module.exports = { PFunction, Builtin, Env, typeOf, show, equal, truthy, applyBinary, checkIndex, builtinArityError };
