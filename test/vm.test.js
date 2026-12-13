const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { run, runVM, parse, compile, disassemble } = require('../src');

// The bytecode VM must behave exactly like the tree-walking interpreter: same output, same errors.
const PROGRAMS = [
  'print(1 + 2 * 3)',
  'print(10 - 4 - 3, 7 / 2, 2 * 3 % 4, -2 + 5)',
  'print(1 < 2 and 2 < 3, not false, 1 == 1, "a" != "b")',
  'fn boom() { print("bad"); return true }\nprint(false and boom())',
  'print(null or "default")',
  'print("n=" + 3, [1, 2] + [3], len("abc"), "abc"[1])',
  'let a = [1, 2]\na[0] = 9\nprint(a)',
  'print([1, "x", [null]])',
  'let x = 1\n{ let x = 2; print(x) }\nprint(x)',
  'let x = 1\n{ x = 5 }\nprint(x)',
  'let x = 1\nlet x = 2',
  'x = 1',
  'let i = 0\nwhile i < 3 { i = i + 1 }\nprint(i)',
  'for i in range(10) { if i == 3 { break } print(i) }',
  'for i in range(4) { if i % 2 == 0 { continue } print(i) }',
  'if false { print(1) }\nelse if false { print(2) }\nelse { print(3) }',
  'for c in "ab" { print(c) }',
  'for i in range(3) { for j in range(3) { if j == 1 { continue }\nif j == 2 { break }\nprint(i, j) } }',
  'let total = 0\nlet i = 0\nwhile true { i = i + 1\nif i > 5 { break }\nif i % 2 == 0 { continue }\ntotal = total + i }\nprint(total)',
  'let s = 0\nfor x in [1, 2, 3] { for y in [10, 20] { if y == 20 { continue } s = s + x * y } }\nprint(s)',
  'fn f() { for x in [1, 2, 3] { if x == 2 { return x } }\nreturn 0 }\nprint(f())',
  'fn fact(n) { if n <= 1 { return 1 } return n * fact(n - 1) }\nprint(fact(10))',
  'fn adder(a) { return fn(b) { return a + b } }\nprint(adder(2)(3))',
  'fn f() { }\nprint(f())',
  'fn mk() { let c = 0; return fn() { c = c + 1; return c } }\nlet a = mk()\nlet b = mk()\nprint(a(), a(), b())',
  'fn outer() { let f = fn() { return y }\nlet y = 2\nreturn f() }\nprint(outer())',
  'fn g() { print("called"); return 1 }\nz = g()',
  'let a = [1]\na[5] = 2',
  'fn g() { print("called"); return 1 }\nlet a = [1]\na[0] = g()\nprint(a)',
  'let a = 1\nprint(a / 0)',
  'print([1][5])',
  'print(1 + null)',
  'print(1 < "a")',
  'print(nope)',
  'let f = 3\nf()',
  'fn f(a) { }\nf()',
  'print(1)\nlet n = 2\nn[0] = 1',
  'print("one")\nprint(1 / 0)',
  'print(sort([3, 1, 2]), reverse([1, 2]), join(["a", "b"], "-"))',
  'print(upper("ab"), split("a,b", ","), num("4") + 1, str(2) + "x")',
  'print(min(3, 1, 2), max(3, 1, 2), abs(-4), floor(2.7), sqrt(9), type([]))',
  'let l = [1]\npush(l, 2)\nprint(pop(l), l)',
  'print(sqrt(-1))',
  'print(range(5000000))',
  'fn g() { }\nprint(g, fn() { })',
  'fn f() { let x = 1 }\nlet x = 5\nf()\nprint(x)',
  'fn f(a) { let a = 2 }\nf(1)',
  'fn f(a, a) { }',
  'let a = 1 let b = 2',
];

test('the VM gives the same output and errors as the interpreter', () => {
  for (const src of PROGRAMS) {
    const a = run(src);
    const b = runVM(src);
    assert.strictEqual(b.output, a.output, `output differs for:\n${src}`);
    assert.strictEqual(b.error && b.error.format(), a.error && a.error.format(), `error differs for:\n${src}`);
  }
});

const dir = path.join(__dirname, '..', 'examples');
fs.readdirSync(dir).filter((f) => f.endsWith('.pb')).forEach((f) => {
  test(`VM runs example ${f} to the expected output`, () => {
    const src = fs.readFileSync(path.join(dir, f), 'utf8');
    const expected = fs.readFileSync(path.join(dir, f.replace('.pb', '.expected')), 'utf8');
    const r = runVM(src);
    assert.strictEqual(r.error, null, r.error && r.error.format());
    assert.strictEqual(r.output, expected);
  });
});

test('VM safety limits stop runaway programs', () => {
  const runaway = runVM('while true { }', { maxSteps: 10000 });
  assert.match(runaway.error.message, /ran too long/);
  assert.match(runVM('fn f() { return f() }\nf()').error.message, /too many nested calls/);
  assert.match(runVM('print(range(5000000))').error.message, /too large/);
});

test('break and continue outside a loop are reported', () => {
  assert.match(runVM('fn f() { break }\nf()').error.message, /only work inside a loop/);
});

test('the disassembler lists the bytecode, including nested functions', () => {
  const listing = disassemble(compile(parse('let x = 1 + 2\nfn f(a) { return a * 2 }\nprint(f(x))')));
  assert.match(listing, /== <main>/);
  assert.match(listing, /BINARY/);
  assert.match(listing, /CLOSURE/);
  assert.match(listing, /== f \(params: a\)/);
  assert.match(listing, /RETURN/);
});

test('runtime errors from the VM point at the right line and column', () => {
  const e = runVM('let a = 1\nprint(a / 0)').error;
  assert.strictEqual(e.kind, 'RuntimeError');
  assert.strictEqual(e.line, 2);
  assert.strictEqual(e.col, 9);
});
