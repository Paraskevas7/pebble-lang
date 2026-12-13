'use strict';
const { PebbleError } = require('./errors');
const { parse } = require('./parser');
const { PFunction, Env, typeOf, show, truthy, applyBinary, checkIndex, builtinArityError, Builtin } = require('./runtime');
const { makeBuiltins } = require('./builtins');

class BreakSignal {}
class ContinueSignal {}
class ReturnSignal { constructor(value) { this.value = value; } }

/**
 * Walks the syntax tree and runs it. This is the reference engine: the bytecode VM must match it.
 * options: out(text) receives printed output; maxSteps stops runaway loops; maxDepth limits recursion.
 */
class Interpreter {
  constructor({ out = () => {}, maxSteps = 2000000, maxDepth = 200 } = {}) {
    this.out = out; this.maxSteps = maxSteps; this.maxDepth = maxDepth;
    this.steps = 0; this.depth = 0;
    this.globals = new Env();
    for (const [name, fn] of makeBuiltins(out, (msg, node) => this.err(msg, node))) this.globals.vars.set(name, fn);
  }

  err(msg, node) { return new PebbleError(msg, node.line, node.col, 'RuntimeError'); }

  tick(node) {
    if (++this.steps > this.maxSteps) throw this.err('the program ran too long (step limit reached)', node);
  }

  run(source) {
    const ast = parse(source);
    this.execBlock(ast.body, this.globals);
  }

  // ---------------------------------------------------------------- statements
  execBlock(stmts, env) { for (const s of stmts) this.exec(s, env); }

  define(env, name, value, node) {
    if (env.vars.has(name)) throw this.err(`'${name}' is already defined in this scope`, node);
    env.vars.set(name, value);
  }

  exec(n, env) {
    this.tick(n);
    switch (n.type) {
      case 'Let': this.define(env, n.name, this.eval(n.init, env), n); return;
      case 'FnDecl': this.define(env, n.name, new PFunction(n.name, n.params, n.body, env), n); return;
      case 'ExprStmt': this.eval(n.expr, env); return;
      case 'Block': this.execBlock(n.body, new Env(env)); return;
      case 'If':
        if (truthy(this.eval(n.cond, env))) this.exec(n.then, env);
        else if (n.otherwise) this.exec(n.otherwise, env);
        return;
      case 'While':
        while (truthy(this.eval(n.cond, env))) {
          this.tick(n);
          try { this.exec(n.body, env); } catch (s) {
            if (s instanceof BreakSignal) break;
            if (s instanceof ContinueSignal) continue;
            throw s;
          }
        }
        return;
      case 'For': {
        const it = this.eval(n.iter, env);
        if (typeof it !== 'string' && !Array.isArray(it)) throw this.err(`can only loop over a list or string, not ${typeOf(it)}`, n.iter);
        for (const item of Array.from(it)) {
          this.tick(n);
          const inner = new Env(env);
          inner.vars.set(n.name, item);
          try { this.exec(n.body, inner); } catch (s) {
            if (s instanceof BreakSignal) break;
            if (s instanceof ContinueSignal) continue;
            throw s;
          }
        }
        return;
      }
      case 'Break': throw new BreakSignal();
      case 'Continue': throw new ContinueSignal();
      case 'Return': throw new ReturnSignal(n.value ? this.eval(n.value, env) : null);
      default: throw this.err(`unknown statement ${n.type}`, n);
    }
  }

  // --------------------------------------------------------------- expressions
  eval(n, env) {
    this.tick(n);
    switch (n.type) {
      case 'Num': case 'Str': case 'Bool': return n.value;
      case 'Null': return null;
      case 'List': return n.items.map((e) => this.eval(e, env));
      case 'Var': {
        const e = env.find(n.name);
        if (!e) throw this.err(`undefined variable '${n.name}'`, n);
        return e.vars.get(n.name);
      }
      case 'FnExpr': return new PFunction(null, n.params, n.body, env);
      case 'Unary': {
        const v = this.eval(n.arg, env);
        if (n.op === 'not') return !truthy(v);
        if (typeof v !== 'number') throw this.err(`cannot negate ${typeOf(v)}`, n);
        return -v;
      }
      case 'Logical': {
        const l = this.eval(n.left, env);
        if (n.op === 'and') return truthy(l) ? this.eval(n.right, env) : l;
        return truthy(l) ? l : this.eval(n.right, env);
      }
      case 'Binary': {
        const a = this.eval(n.left, env), b = this.eval(n.right, env);
        return applyBinary(n.op, a, b, (msg) => this.err(msg, n));
      }
      case 'Assign': return this.assign(n, env);
      case 'Index': {
        const obj = this.eval(n.obj, env), idx = this.eval(n.index, env);
        checkIndex(obj, idx, (msg) => this.err(msg, n));
        return obj[idx];
      }
      case 'Call': return this.call(n, env);
      default: throw this.err(`unknown expression ${n.type}`, n);
    }
  }

  assign(n, env) {
    const t = n.target;
    if (t.type === 'Var') {
      const e = env.find(t.name);
      if (!e) throw this.err(`undefined variable '${t.name}' (declare it with let first)`, t);
      const v = this.eval(n.value, env);
      e.vars.set(t.name, v);
      return v;
    }
    const obj = this.eval(t.obj, env), idx = this.eval(t.index, env);
    if (!Array.isArray(obj)) throw this.err(`cannot change items of ${typeOf(obj)}; only lists can be changed`, t);
    checkIndex(obj, idx, (msg) => this.err(msg, t));
    const v = this.eval(n.value, env);
    obj[idx] = v;
    return v;
  }

  call(n, env) {
    const f = this.eval(n.callee, env);
    const args = n.args.map((a) => this.eval(a, env));
    if (f instanceof Builtin) {
      const arityMsg = builtinArityError(f, args.length);
      if (arityMsg) throw this.err(arityMsg, n);
      return f.fn(args, n);
    }
    if (!(f instanceof PFunction)) throw this.err(`cannot call ${typeOf(f)} (it is not a function)`, n);
    if (args.length !== f.params.length) {
      throw this.err(`${f.name || 'function'} expects ${f.params.length} argument(s) but got ${args.length}`, n);
    }
    if (this.depth >= this.maxDepth) throw this.err('too many nested calls (is a function calling itself forever?)', n);
    const local = new Env(f.closure);
    f.params.forEach((name, i) => local.vars.set(name, args[i]));
    this.depth++;
    try {
      this.execBlock(f.body.body, local);
      return null;
    } catch (s) {
      if (s instanceof ReturnSignal) return s.value;
      if (s instanceof BreakSignal || s instanceof ContinueSignal) throw this.err("'break' and 'continue' only work inside a loop", n);
      throw s;
    } finally { this.depth--; }
  }
}

module.exports = { Interpreter, show };
