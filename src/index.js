'use strict';
const { tokenize } = require('./lexer');
const { parse } = require('./parser');
const { Interpreter, show } = require('./interpreter');
const { compile, disassemble } = require('./compiler');
const { VM } = require('./vm');
const { PebbleError } = require('./errors');

/** Run a program with the tree-walking interpreter. Returns { output, error, steps }. */
function run(source, options = {}) {
  let output = '';
  const interp = new Interpreter({ ...options, out: (t) => { output += t; } });
  try {
    interp.run(source);
    return { output, error: null, steps: interp.steps };
  } catch (e) {
    if (e instanceof PebbleError) return { output, error: e, steps: interp.steps };
    throw e;
  }
}

/** Run a program on the bytecode VM. Same result shape as run(). */
function runVM(source, options = {}) {
  let output = '';
  const vm = new VM({ ...options, out: (t) => { output += t; } });
  try {
    vm.run(source);
    return { output, error: null, steps: vm.steps };
  } catch (e) {
    if (e instanceof PebbleError) return { output, error: e, steps: vm.steps };
    throw e;
  }
}

module.exports = { tokenize, parse, run, runVM, compile, disassemble, show, PebbleError };
