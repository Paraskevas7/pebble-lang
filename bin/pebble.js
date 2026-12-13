#!/usr/bin/env node
// Usage: node bin/pebble.js program.pb          run a file (tree-walking interpreter)
//        node bin/pebble.js --vm program.pb     run a file on the bytecode VM
//        node bin/pebble.js --disasm program.pb print the bytecode
//        node bin/pebble.js --tokens file.pb    print the tokens
//        node bin/pebble.js --ast file.pb       print the syntax tree
const fs = require('fs');
const { run, runVM, tokenize, parse, compile, disassemble, PebbleError } = require('../src');

const args = process.argv.slice(2);
const flags = [];
while (args[0] && args[0].startsWith('--')) flags.push(args.shift());
if (!args[0]) { console.error('usage: pebble [--vm|--disasm|--tokens|--ast] program.pb'); process.exit(2); }
const src = fs.readFileSync(args[0], 'utf8');
try {
  if (flags.includes('--tokens')) tokenize(src).forEach((t) => console.log(`${t.line}:${t.col}\t${t.type}\t${JSON.stringify(t.value)}`));
  else if (flags.includes('--ast')) console.log(JSON.stringify(parse(src), null, 2));
  else if (flags.includes('--disasm')) console.log(disassemble(compile(parse(src))));
  else {
    const r = flags.includes('--vm') ? runVM(src) : run(src);
    process.stdout.write(r.output);
    if (r.error) { console.error(r.error.format()); process.exit(1); }
  }
} catch (e) {
  if (e instanceof PebbleError) { console.error(e.format()); process.exit(1); }
  throw e;
}
