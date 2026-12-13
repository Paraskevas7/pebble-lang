'use strict';
// The bytecode virtual machine: runs the programs produced by src/compiler.js.
// It has an operand stack and a stack of call frames, and it must give the same results and
// error messages as the tree-walking interpreter (test/vm.test.js checks this).
const { PebbleError } = require('./errors');
const { parse } = require('./parser');
const { compile } = require('./compiler');
const { PFunction, Builtin, Env, typeOf, truthy, applyBinary, checkIndex, builtinArityError } = require('./runtime');
const { makeBuiltins } = require('./builtins');

/** One active call: which code is running, where it is up to, its scope, and where its operands start. */
class Frame {
  constructor(proto, env, base) { this.proto = proto; this.ip = 0; this.env = env; this.base = base; }
}

class VM {
  /** options: out(text) receives printed output; maxSteps stops runaway loops; maxDepth limits recursion. */
  constructor({ out = () => {}, maxSteps = 2000000, maxDepth = 200 } = {}) {
    this.out = out; this.maxSteps = maxSteps; this.maxDepth = maxDepth;
    this.steps = 0;
    this.globals = new Env();
    for (const [name, fn] of makeBuiltins(out, (msg, node) => this.err(msg, node))) this.globals.vars.set(name, fn);
  }

  err(msg, pos) { return new PebbleError(msg, pos.line, pos.col, 'RuntimeError'); }

  run(source) {
    this.execute(compile(parse(source)));
  }

  execute(main) {
    const stack = [];
    const frames = [new Frame(main, this.globals, 0)];
    const pop = () => stack.pop();
    const top = () => stack[stack.length - 1];

    while (frames.length > 0) {
      const frame = frames[frames.length - 1];
      const { op, arg } = frame.proto.code[frame.ip];
      const pos = frame.proto.pos[frame.ip];
      frame.ip++;
      if (++this.steps > this.maxSteps) throw this.err('the program ran too long (step limit reached)', pos);

      switch (op) {
        case 'CONST': stack.push(arg); break;
        case 'LIST': stack.push(stack.splice(stack.length - arg, arg)); break;
        case 'GET': {
          const e = frame.env.find(arg);
          if (!e) throw this.err(`undefined variable '${arg}'`, pos);
          stack.push(e.vars.get(arg));
          break;
        }
        case 'DEFINE': {
          if (frame.env.vars.has(arg)) throw this.err(`'${arg}' is already defined in this scope`, pos);
          frame.env.vars.set(arg, pop());
          break;
        }
        case 'ASSERT_DEFINED':
          if (!frame.env.find(arg)) throw this.err(`undefined variable '${arg}' (declare it with let first)`, pos);
          break;
        case 'SET': {
          const e = frame.env.find(arg);
          if (!e) throw this.err(`undefined variable '${arg}' (declare it with let first)`, pos);
          e.vars.set(arg, top()); // an assignment leaves its value on the stack
          break;
        }
        case 'POP': pop(); break;
        case 'PUSH_ENV': frame.env = new Env(frame.env); break;
        case 'POP_ENV': frame.env = frame.env.parent; break;
        case 'JUMP': frame.ip = arg; break;
        case 'JUMP_IF_FALSE': if (!truthy(pop())) frame.ip = arg; break;
        case 'JUMP_IF_FALSE_KEEP': if (!truthy(top())) frame.ip = arg; break;
        case 'JUMP_IF_TRUE_KEEP': if (truthy(top())) frame.ip = arg; break;
        case 'NOT': stack.push(!truthy(pop())); break;
        case 'NEGATE': {
          const v = pop();
          if (typeof v !== 'number') throw this.err(`cannot negate ${typeOf(v)}`, pos);
          stack.push(-v);
          break;
        }
        case 'BINARY': {
          const b = pop(), a = pop();
          stack.push(applyBinary(arg, a, b, (msg) => this.err(msg, pos)));
          break;
        }
        case 'INDEX': {
          const idx = pop(), obj = pop();
          checkIndex(obj, idx, (msg) => this.err(msg, pos));
          stack.push(obj[idx]);
          break;
        }
        case 'CHECK_LIST_SET': {
          const obj = stack[stack.length - 2], idx = top();
          if (!Array.isArray(obj)) throw this.err(`cannot change items of ${typeOf(obj)}; only lists can be changed`, pos);
          checkIndex(obj, idx, (msg) => this.err(msg, pos));
          break;
        }
        case 'STORE_INDEX': {
          const v = pop(), idx = pop(), obj = pop();
          obj[idx] = v;
          stack.push(v);
          break;
        }
        case 'CLOSURE': stack.push(new PFunction(arg.name, arg.params, arg, frame.env)); break;
        case 'CALL': {
          const args = stack.splice(stack.length - arg, arg);
          const f = pop();
          if (f instanceof Builtin) {
            const msg = builtinArityError(f, args.length);
            if (msg) throw this.err(msg, pos);
            stack.push(f.fn(args, pos));
            break;
          }
          if (!(f instanceof PFunction)) throw this.err(`cannot call ${typeOf(f)} (it is not a function)`, pos);
          if (args.length !== f.params.length) {
            throw this.err(`${f.name || 'function'} expects ${f.params.length} argument(s) but got ${args.length}`, pos);
          }
          if (frames.length - 1 >= this.maxDepth) throw this.err('too many nested calls (is a function calling itself forever?)', pos);
          const env = new Env(f.closure);
          f.params.forEach((name, i) => env.vars.set(name, args[i]));
          frames.push(new Frame(f.body, env, stack.length));
          break;
        }
        case 'ITERATE': {
          const it = pop();
          if (typeof it !== 'string' && !Array.isArray(it)) throw this.err(`can only loop over a list or string, not ${typeOf(it)}`, pos);
          stack.push({ items: Array.from(it), next: 0 });
          break;
        }
        case 'NEXT': {
          const it = top();
          if (it.next >= it.items.length) frame.ip = arg;
          else stack.push(it.items[it.next++]);
          break;
        }
        case 'RETURN': {
          const value = pop();
          const finished = frames.pop();
          stack.length = finished.base; // discard anything the function left on the stack, such as loop iterators
          if (frames.length === 0) return;
          stack.push(value);
          break;
        }
        case 'FAIL': throw this.err(arg, pos);
        default: throw new Error(`unknown instruction ${op}`);
      }
    }
  }
}

module.exports = { VM };
