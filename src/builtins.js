'use strict';
const { Builtin, typeOf, show } = require('./runtime');

/**
 * The built-in functions, shared by both engines.
 * out(text) receives printed output; err(message, node) builds the error to throw,
 * where node has the line and column to report.
 * Returns a Map from name to Builtin.
 */
function makeBuiltins(out, err) {
  const table = new Map();
  const def = (name, arity, fn) => table.set(name, new Builtin(name, arity, fn));
  const needNum = (v, who, node) => { if (typeof v !== 'number') throw err(`${who} needs a number but got ${typeOf(v)}`, node); return v; };
  const needList = (v, who, node) => { if (!Array.isArray(v)) throw err(`${who} needs a list but got ${typeOf(v)}`, node); return v; };
  const needStr = (v, who, node) => { if (typeof v !== 'string') throw err(`${who} needs a string but got ${typeOf(v)}`, node); return v; };

  def('print', [0, Infinity], (a) => { out(a.map((x) => show(x)).join(' ') + '\n'); return null; });
  def('len', 1, ([x], n) => {
    if (typeof x === 'string' || Array.isArray(x)) return x.length;
    throw err(`len needs a string or list but got ${typeOf(x)}`, n);
  });
  def('type', 1, ([x]) => typeOf(x));
  def('str', 1, ([x]) => show(x));
  def('num', 1, ([x], n) => {
    if (typeof x === 'number') return x;
    const v = typeof x === 'string' && x.trim() !== '' ? Number(x) : NaN;
    if (Number.isNaN(v)) throw err(`cannot turn ${show(x, true)} into a number`, n);
    return v;
  });
  def('range', [1, 2], (a, n) => {
    const lo = a.length === 2 ? needNum(a[0], 'range', n) : 0;
    const hi = needNum(a[a.length - 1], 'range', n);
    if (hi - lo > 1000000) throw err('range is too large (max 1,000,000 items)', n);
    const items = [];
    for (let i = lo; i < hi; i++) items.push(i);
    return items;
  });
  def('push', 2, ([l, x], n) => { needList(l, 'push', n).push(x); return l; });
  def('pop', 1, ([l], n) => {
    if (!needList(l, 'pop', n).length) throw err('cannot pop from an empty list', n);
    return l.pop();
  });
  def('sort', 1, ([l], n) => {
    needList(l, 'sort', n);
    if (l.every((x) => typeof x === 'number')) return [...l].sort((a, b) => a - b);
    if (l.every((x) => typeof x === 'string')) return [...l].sort();
    throw err('sort needs a list of only numbers or only strings', n);
  });
  def('reverse', 1, ([l], n) => [...needList(l, 'reverse', n)].reverse());
  def('join', 2, ([l, sep], n) => needList(l, 'join', n).map((x) => show(x)).join(needStr(sep, 'join', n)));
  def('split', 2, ([s, sep], n) => needStr(s, 'split', n).split(needStr(sep, 'split', n)));
  def('upper', 1, ([s], n) => needStr(s, 'upper', n).toUpperCase());
  def('lower', 1, ([s], n) => needStr(s, 'lower', n).toLowerCase());
  def('abs', 1, ([x], n) => Math.abs(needNum(x, 'abs', n)));
  def('floor', 1, ([x], n) => Math.floor(needNum(x, 'floor', n)));
  def('sqrt', 1, ([x], n) => {
    if (needNum(x, 'sqrt', n) < 0) throw err('sqrt of a negative number', n);
    return Math.sqrt(x);
  });
  def('min', [1, Infinity], (a, n) => Math.min(...a.map((x) => needNum(x, 'min', n))));
  def('max', [1, Infinity], (a, n) => Math.max(...a.map((x) => needNum(x, 'max', n))));
  return table;
}

module.exports = { makeBuiltins };
