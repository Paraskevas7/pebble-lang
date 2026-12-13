# Pebble

[![CI](https://github.com/Paraskevas7/pebble-lang/actions/workflows/ci.yml/badge.svg)](https://github.com/Paraskevas7/pebble-lang/actions)

**Pebble is a tiny programming language I built from scratch**: a tokenizer, a recursive-descent parser, a
tree-walking interpreter, and a bytecode compiler with a stack-based virtual machine. It is plain JavaScript with no libraries.

**[Open the playground in your browser (works on phones)](https://paraskevas7.github.io/pebble-lang/)**

```
fn makeCounter() {
  let count = 0
  return fn() {
    count = count + 1
    return count
  }
}

let a = makeCounter()
print(a(), a(), a())          # 1 2 3
```

## The language

| Feature | Example |
|---|---|
| Values | numbers `3.14`, strings `"hi"`, booleans, `null`, lists `[1, 2]` |
| Variables | `let x = 1`, then `x = x + 1` (block scoping) |
| Operators | `+ - * / %`, `== != < <= > >=`, `and or not` (short-circuit) |
| Control flow | `if / else if / else`, `while`, `for x in list`, `break`, `continue` |
| Functions | `fn add(a, b) { return a + b }`, recursion, anonymous `fn(x) { ... }`, closures |
| Lists and strings | indexing `xs[0]`, assignment `xs[0] = 9`, `+` joins lists |
| Built-ins | `print len str num type range push pop sort reverse join split upper lower abs floor sqrt min max` |

Only `false` and `null` count as false. Statements end with a new line or `;`. Comments start with `#`.

## How it works

```
                                       +--> interpreter (tree walking) --> output
source --tokenize--> parse --> syntax tree
 lexer.js            parser.js          +--> compiler --> bytecode --> vm --> output
                                         compiler.js       vm.js
```

1. **Lexer** (`src/lexer.js`) turns characters into tokens with line and column numbers. Newlines inside `( )` and `[ ]` are ignored so long calls can span lines.
2. **Parser** (`src/parser.js`) uses recursive descent with one function per precedence level, so `1 + 2 * 3` is parsed as `1 + (2 * 3)`. The grammar is written at the top of the file.
3. **Two engines, one language.** The **interpreter** (`src/interpreter.js`) walks the tree and is the reference. The **compiler** (`src/compiler.js`) turns the tree into a flat list of stack-machine instructions: `if`, loops, `break`, `continue` and `and`/`or` become jumps, and every instruction keeps the source position it came from. The **virtual machine** (`src/vm.js`) runs those instructions with an operand stack and a stack of call frames. Shared pieces (values, operators, built-ins) live in `src/runtime.js` and `src/builtins.js`, so the two engines can't drift apart.
4. **Parity tests.** `test/vm.test.js` runs dozens of programs on both engines and requires the same output and the same error messages. That includes closures, nested loops with `break` and `continue`, `return` from inside a loop, and evaluation order when an assignment fails.
5. **Errors** point at the exact place: `RuntimeError at line 2, column 9: division by zero`.
6. **Safety limits**: a step limit stops infinite loops and a depth limit stops runaway recursion, so the playground can never freeze your browser tab.

On `fib(24)` the VM averages about 56 ms per run against about 221 ms for the interpreter (3 runs, Node 22, same machine). Numbers depend on the machine, but the gap comes from the design: no recursion through the tree and no exceptions for control flow.

## Run it

```bash
npm test                              # 32 tests: lexer, parser, interpreter, VM parity, errors, limits, examples
node bin/pebble.js examples/fizzbuzz.pb
node bin/pebble.js --vm examples/fizzbuzz.pb    # run on the bytecode VM
node bin/pebble.js --disasm examples/hello.pb   # see the bytecode
node bin/pebble.js --tokens examples/hello.pb   # see the tokens
node bin/pebble.js --ast examples/hello.pb      # see the syntax tree
npm run build                         # rebuild the browser bundle in docs/
```

`examples/` holds small programs (FizzBuzz, Fibonacci, prime sieve, bubble sort, closures). Each one has a `.expected`
file, and the tests check that running the program gives exactly that output.

## Ideas to extend
Resolve variables to slots at compile time (the VM still looks them up by name), maps/dictionaries, a static type checker,
string interpolation, a debugger that steps through the bytecode in the playground.

## License
MIT
