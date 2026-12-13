'use strict';
// Bytecode compiler: turns the syntax tree into a program for a stack machine (see src/vm.js).
//
// Each function becomes a FunctionProto: a flat list of instructions. Every instruction also records
// the source position it came from, so runtime errors point at the right line and column.
// Control flow (if, while, for, break, continue, and/or) becomes jumps, not exceptions.

class FunctionProto {
  constructor(name, params) {
    this.name = name;
    this.params = params;
    this.code = []; // { op, arg }
    this.pos = [];  // { line, col } for each instruction
  }
}

/** Compiles one function body. `scopeDepth` counts the environments pushed at the current point. */
class FunctionCompiler {
  constructor(proto) {
    this.proto = proto;
    this.scopeDepth = 0;
    this.loops = []; // innermost loop last
  }

  emit(op, arg, node) {
    this.proto.code.push({ op, arg });
    this.proto.pos.push({ line: node.line, col: node.col });
    return this.proto.code.length - 1;
  }

  here() { return this.proto.code.length; }

  patch(at, target) { this.proto.code[at].arg = target; }

  /** Emits POP_ENV for every scope above `target`, without changing the compiler's own depth. */
  unwindTo(target, node) {
    for (let i = this.scopeDepth; i > target; i--) this.emit('POP_ENV', null, node);
  }

  statements(list) { for (const s of list) this.statement(s); }

  block(stmts, node) {
    this.emit('PUSH_ENV', null, node);
    this.scopeDepth++;
    this.statements(stmts);
    this.scopeDepth--;
    this.emit('POP_ENV', null, node);
  }

  statement(n) {
    switch (n.type) {
      case 'Let':
        this.expression(n.init);
        this.emit('DEFINE', n.name, n);
        return;
      case 'FnDecl':
        this.closure(n);
        this.emit('DEFINE', n.name, n);
        return;
      case 'ExprStmt':
        this.expression(n.expr);
        this.emit('POP', null, n);
        return;
      case 'Block':
        this.block(n.body, n);
        return;
      case 'If': {
        this.expression(n.cond);
        const toElse = this.emit('JUMP_IF_FALSE', null, n.cond);
        this.statement(n.then);
        if (n.otherwise) {
          const toEnd = this.emit('JUMP', null, n);
          this.patch(toElse, this.here());
          this.statement(n.otherwise);
          this.patch(toEnd, this.here());
        } else {
          this.patch(toElse, this.here());
        }
        return;
      }
      case 'While': {
        const top = this.here();
        this.expression(n.cond);
        const exit = this.emit('JUMP_IF_FALSE', null, n.cond);
        const loop = { outer: this.scopeDepth, keep: this.scopeDepth, breaks: [], continues: [] };
        this.loops.push(loop);
        this.statement(n.body);
        this.loops.pop();
        this.emit('JUMP', top, n);
        const end = this.here();
        this.patch(exit, end);
        loop.breaks.forEach((at) => this.patch(at, end));
        loop.continues.forEach((at) => this.patch(at, top));
        return;
      }
      case 'For': {
        this.expression(n.iter);
        this.emit('ITERATE', null, n.iter); // replaces the iterable with an iterator on the stack
        const top = this.here();
        const finished = this.emit('NEXT', null, n); // pushes the next item, or jumps when done
        this.emit('PUSH_ENV', null, n);
        this.scopeDepth++;
        this.emit('DEFINE', n.name, n);
        // break leaves the loop variable's scope; continue keeps it until the end of the iteration
        const loop = { outer: this.scopeDepth - 1, keep: this.scopeDepth, breaks: [], continues: [] };
        this.loops.push(loop);
        this.statement(n.body);
        this.loops.pop();
        const next = this.here();
        this.emit('POP_ENV', null, n);
        this.scopeDepth--;
        this.emit('JUMP', top, n);
        const done = this.here();
        this.emit('POP', null, n); // drop the iterator
        this.patch(finished, done);
        loop.breaks.forEach((at) => this.patch(at, done));
        loop.continues.forEach((at) => this.patch(at, next));
        return;
      }
      case 'Break':
      case 'Continue': {
        const loop = this.loops[this.loops.length - 1];
        if (!loop) {
          this.emit('FAIL', "'break' and 'continue' only work inside a loop", n);
          return;
        }
        if (n.type === 'Break') {
          this.unwindTo(loop.outer, n);
          loop.breaks.push(this.emit('JUMP', null, n));
        } else {
          this.unwindTo(loop.keep, n);
          loop.continues.push(this.emit('JUMP', null, n));
        }
        return;
      }
      case 'Return':
        if (n.value) this.expression(n.value);
        else this.emit('CONST', null, n);
        this.emit('RETURN', null, n);
        return;
      default:
        throw new Error(`unknown statement ${n.type}`);
    }
  }

  expression(n) {
    switch (n.type) {
      case 'Num': case 'Str': case 'Bool':
        this.emit('CONST', n.value, n);
        return;
      case 'Null':
        this.emit('CONST', null, n);
        return;
      case 'List':
        n.items.forEach((e) => this.expression(e));
        this.emit('LIST', n.items.length, n);
        return;
      case 'Var':
        this.emit('GET', n.name, n);
        return;
      case 'FnExpr':
        this.closure(n);
        return;
      case 'Unary':
        this.expression(n.arg);
        this.emit(n.op === 'not' ? 'NOT' : 'NEGATE', null, n);
        return;
      case 'Logical': {
        // and: if the left side is falsy it is the result; otherwise it is dropped and the right side is.
        this.expression(n.left);
        const skip = this.emit(n.op === 'and' ? 'JUMP_IF_FALSE_KEEP' : 'JUMP_IF_TRUE_KEEP', null, n);
        this.emit('POP', null, n);
        this.expression(n.right);
        this.patch(skip, this.here());
        return;
      }
      case 'Binary':
        this.expression(n.left);
        this.expression(n.right);
        this.emit('BINARY', n.op, n);
        return;
      case 'Assign':
        this.assignment(n);
        return;
      case 'Index':
        this.expression(n.obj);
        this.expression(n.index);
        this.emit('INDEX', null, n);
        return;
      case 'Call':
        this.expression(n.callee);
        n.args.forEach((a) => this.expression(a));
        this.emit('CALL', n.args.length, n);
        return;
      default:
        throw new Error(`unknown expression ${n.type}`);
    }
  }

  assignment(n) {
    const t = n.target;
    if (t.type === 'Var') {
      this.emit('ASSERT_DEFINED', t.name, t); // checked before the value is computed, as the interpreter does
      this.expression(n.value);
      this.emit('SET', t.name, t);
      return;
    }
    this.expression(t.obj);
    this.expression(t.index);
    this.emit('CHECK_LIST_SET', null, t);
    this.expression(n.value);
    this.emit('STORE_INDEX', null, t);
  }

  closure(n) {
    const proto = new FunctionProto(n.name || null, n.params);
    const inner = new FunctionCompiler(proto);
    inner.statements(n.body.body); // a function's body runs directly in its own scope
    inner.emit('CONST', null, n.body); // an implicit "return null" at the end
    inner.emit('RETURN', null, n.body);
    this.emit('CLOSURE', proto, n);
  }
}

/** Compiles a parsed program. The result is the program's top-level function. */
function compile(ast) {
  const proto = new FunctionProto('<main>', []);
  const c = new FunctionCompiler(proto);
  c.statements(ast.body);
  const end = { line: 0, col: 0 };
  c.emit('CONST', null, end);
  c.emit('RETURN', null, end);
  return proto;
}

/** A readable listing of the bytecode, including nested functions. */
function disassemble(proto) {
  const lines = [];
  const dump = (p) => {
    lines.push(`== ${p.name || 'anonymous function'} (params: ${p.params.length ? p.params.join(', ') : 'none'})`);
    p.code.forEach((ins, i) => {
      const { line, col } = p.pos[i];
      let arg = '';
      if (ins.arg instanceof FunctionProto) arg = `<fn ${ins.arg.name || 'anonymous'}>`;
      else if (ins.arg !== null && ins.arg !== undefined) arg = JSON.stringify(ins.arg);
      lines.push(`  ${String(i).padStart(4)}  ${`${line}:${col}`.padEnd(7)} ${ins.op.padEnd(18)} ${arg}`.trimEnd());
    });
    for (const ins of p.code) {
      if (ins.arg instanceof FunctionProto) { lines.push(''); dump(ins.arg); }
    }
  };
  dump(proto);
  return lines.join('\n');
}

module.exports = { compile, disassemble, FunctionProto };
