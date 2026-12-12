// Z80 CPU core in JavaScript.
// Sostituisce il core C di Marcel de Kogel usato in emul.c (Z80.c 1.2).
// Interfaccia: new Z80({read, write, input, output}); step() -> T-states.
'use strict';

const FC = 0x01, FN = 0x02, FP = 0x04, F3 = 0x08, FH = 0x10, F5 = 0x20, FZ = 0x40, FS = 0x80;

const SZ = new Uint8Array(256), SZP = new Uint8Array(256);
for (let i = 0; i < 256; i++) {
  let p = i; p ^= p >> 4; p ^= p >> 2; p ^= p >> 1;
  SZ[i] = (i & (FS | F5 | F3)) | (i === 0 ? FZ : 0);
  SZP[i] = SZ[i] | ((p & 1) ? 0 : FP);
}

const CYC = [
  4,10,7,6,4,4,7,4,4,11,7,6,4,4,7,4,
  8,10,7,6,4,4,7,4,12,11,7,6,4,4,7,4,
  7,10,16,6,4,4,7,4,7,11,16,6,4,4,7,4,
  7,10,13,6,11,11,10,4,7,11,13,6,4,4,7,4,
  4,4,4,4,4,4,7,4,4,4,4,4,4,4,7,4,
  4,4,4,4,4,4,7,4,4,4,4,4,4,4,7,4,
  4,4,4,4,4,4,7,4,4,4,4,4,4,4,7,4,
  7,7,7,7,7,7,4,7,4,4,4,4,4,4,7,4,
  4,4,4,4,4,4,7,4,4,4,4,4,4,4,7,4,
  4,4,4,4,4,4,7,4,4,4,4,4,4,4,7,4,
  4,4,4,4,4,4,7,4,4,4,4,4,4,4,7,4,
  4,4,4,4,4,4,7,4,4,4,4,4,4,4,7,4,
  5,10,10,10,10,11,7,11,5,10,10,0,10,17,7,11,
  5,10,10,11,10,11,7,11,5,4,10,11,10,0,7,11,
  5,10,10,19,10,11,7,11,5,4,10,4,10,0,7,11,
  5,10,10,4,10,11,7,11,5,6,10,4,10,0,7,11,
];

class Z80 {
  constructor(bus) {
    this.bus = bus;
    this.reset();
  }

  reset() {
    this.a = 0xff; this.f = 0xff; this.b = 0; this.c = 0; this.d = 0; this.e = 0; this.h = 0; this.l = 0;
    this.a_ = 0; this.f_ = 0; this.b_ = 0; this.c_ = 0; this.d_ = 0; this.e_ = 0; this.h_ = 0; this.l_ = 0;
    this.ix = 0xffff; this.iy = 0xffff; this.sp = 0xffff; this.pc = 0;
    this.i = 0; this.r = 0; this.iff1 = 0; this.iff2 = 0; this.im = 0;
    this.halted = false; this.eiDelay = false;
  }

  // ---- bus helpers
  rd(a) { return this.bus.read(a & 0xffff); }
  wr(a, v) { this.bus.write(a & 0xffff, v & 0xff); }
  rd16(a) { return this.rd(a) | (this.rd(a + 1) << 8); }
  wr16(a, v) { this.wr(a, v); this.wr(a + 1, v >> 8); }
  fetch() { const v = this.rd(this.pc); this.pc = (this.pc + 1) & 0xffff; return v; }
  fetch16() { const v = this.rd16(this.pc); this.pc = (this.pc + 2) & 0xffff; return v; }
  fetchD() { const d = this.fetch(); return d < 128 ? d : d - 256; }
  push(v) { this.sp = (this.sp - 2) & 0xffff; this.wr16(this.sp, v); }
  pop() { const v = this.rd16(this.sp); this.sp = (this.sp + 2) & 0xffff; return v; }
  incR() { this.r = (this.r & 0x80) | ((this.r + 1) & 0x7f); }

  get bc() { return (this.b << 8) | this.c; } set bc(v) { this.b = (v >> 8) & 0xff; this.c = v & 0xff; }
  get de() { return (this.d << 8) | this.e; } set de(v) { this.d = (v >> 8) & 0xff; this.e = v & 0xff; }
  get hl() { return (this.h << 8) | this.l; } set hl(v) { this.h = (v >> 8) & 0xff; this.l = v & 0xff; }
  get af() { return (this.a << 8) | this.f; } set af(v) { this.a = (v >> 8) & 0xff; this.f = v & 0xff; }

  // index-aware HL access (idx: 0=HL 1=IX 2=IY)
  getHL(idx) { return idx === 0 ? this.hl : idx === 1 ? this.ix : this.iy; }
  setHL(idx, v) { v &= 0xffff; if (idx === 0) this.hl = v; else if (idx === 1) this.ix = v; else this.iy = v; }

  getR(r, idx) {
    switch (r) {
      case 0: return this.b; case 1: return this.c; case 2: return this.d; case 3: return this.e;
      case 4: return idx === 0 ? this.h : (this.getHL(idx) >> 8);
      case 5: return idx === 0 ? this.l : (this.getHL(idx) & 0xff);
      case 7: return this.a;
    }
  }
  setR(r, v, idx) {
    v &= 0xff;
    switch (r) {
      case 0: this.b = v; break; case 1: this.c = v; break; case 2: this.d = v; break; case 3: this.e = v; break;
      case 4: if (idx === 0) this.h = v; else this.setHL(idx, (this.getHL(idx) & 0xff) | (v << 8)); break;
      case 5: if (idx === 0) this.l = v; else this.setHL(idx, (this.getHL(idx) & 0xff00) | v); break;
      case 7: this.a = v; break;
    }
  }
  getRP(p, idx) { switch (p) { case 0: return this.bc; case 1: return this.de; case 2: return this.getHL(idx); case 3: return this.sp; } }
  setRP(p, v, idx) { v &= 0xffff; switch (p) { case 0: this.bc = v; break; case 1: this.de = v; break; case 2: this.setHL(idx, v); break; case 3: this.sp = v; break; } }

  cond(c) {
    const f = this.f;
    switch (c) {
      case 0: return !(f & FZ); case 1: return !!(f & FZ);
      case 2: return !(f & FC); case 3: return !!(f & FC);
      case 4: return !(f & FP); case 5: return !!(f & FP);
      case 6: return !(f & FS); case 7: return !!(f & FS);
    }
  }

  // ---- ALU
  add8(v, c) {
    const a = this.a, r = a + v + c;
    this.f = SZ[r & 0xff] | (r > 0xff ? FC : 0) | ((a ^ v ^ r) & FH) | (((a ^ ~v) & (a ^ r) & 0x80) ? FP : 0);
    this.a = r & 0xff;
  }
  sub8(v, c, store) {
    const a = this.a, r = a - v - c;
    const f = SZ[r & 0xff] | FN | (r < 0 ? FC : 0) | ((a ^ v ^ r) & FH) | (((a ^ v) & (a ^ r) & 0x80) ? FP : 0);
    if (store) { this.a = r & 0xff; this.f = f; }
    else this.f = (f & ~(F5 | F3)) | (v & (F5 | F3)); // CP: flags 5/3 from operand
  }
  alu(op, v) {
    switch (op) {
      case 0: this.add8(v, 0); break;
      case 1: this.add8(v, this.f & FC); break;
      case 2: this.sub8(v, 0, true); break;
      case 3: this.sub8(v, this.f & FC, true); break;
      case 4: this.a &= v; this.f = SZP[this.a] | FH; break;
      case 5: this.a ^= v; this.f = SZP[this.a]; break;
      case 6: this.a |= v; this.f = SZP[this.a]; break;
      case 7: this.sub8(v, 0, false); break;
    }
  }
  inc8(v) { const r = (v + 1) & 0xff; this.f = (this.f & FC) | SZ[r] | ((r & 0x0f) === 0 ? FH : 0) | (v === 0x7f ? FP : 0); return r; }
  dec8(v) { const r = (v - 1) & 0xff; this.f = (this.f & FC) | SZ[r] | FN | ((v & 0x0f) === 0 ? FH : 0) | (v === 0x80 ? FP : 0); return r; }
  add16(a, b) {
    const r = a + b;
    this.f = (this.f & (FS | FZ | FP)) | (r > 0xffff ? FC : 0) | (((a ^ b ^ r) >> 8) & FH) | ((r >> 8) & (F5 | F3));
    return r & 0xffff;
  }
  adc16(v) {
    const a = this.hl, c = this.f & FC, r = a + v + c;
    this.f = (r > 0xffff ? FC : 0) | (((a ^ v ^ r) >> 8) & FH) | (((a ^ ~v) & (a ^ r) & 0x8000) ? FP : 0) |
      ((r >> 8) & (FS | F5 | F3)) | ((r & 0xffff) === 0 ? FZ : 0);
    this.hl = r & 0xffff;
  }
  sbc16(v) {
    const a = this.hl, c = this.f & FC, r = a - v - c;
    this.f = FN | (r < 0 ? FC : 0) | (((a ^ v ^ r) >> 8) & FH) | (((a ^ v) & (a ^ r) & 0x8000) ? FP : 0) |
      ((r >> 8) & (FS | F5 | F3)) | ((r & 0xffff) === 0 ? FZ : 0);
    this.hl = r & 0xffff;
  }
  rot(op, v) {
    let r, c;
    switch (op) {
      case 0: c = v >> 7; r = ((v << 1) | c) & 0xff; break;           // RLC
      case 1: c = v & 1; r = (v >> 1) | (c << 7); break;              // RRC
      case 2: c = v >> 7; r = ((v << 1) | (this.f & FC)) & 0xff; break; // RL
      case 3: c = v & 1; r = (v >> 1) | ((this.f & FC) << 7); break;  // RR
      case 4: c = v >> 7; r = (v << 1) & 0xff; break;                 // SLA
      case 5: c = v & 1; r = (v >> 1) | (v & 0x80); break;            // SRA
      case 6: c = v >> 7; r = ((v << 1) | 1) & 0xff; break;           // SLL (undoc)
      case 7: c = v & 1; r = v >> 1; break;                           // SRL
    }
    this.f = SZP[r] | c;
    return r;
  }
  daa() {
    let a = this.a, corr = 0, c = this.f & FC;
    const h = this.f & FH, n = this.f & FN;
    if (h || (a & 0x0f) > 9) corr |= 0x06;
    if (c || a > 0x99) { corr |= 0x60; c = FC; }
    const r = n ? (a - corr) & 0xff : (a + corr) & 0xff;
    const hf = n ? (h && (a & 0x0f) < 6 ? FH : 0) : ((a & 0x0f) > 9 ? FH : 0);
    this.a = r;
    this.f = SZP[r] | c | n | hf;
  }

  nmi() {
    this.halted = false;
    this.iff2 = this.iff1; this.iff1 = 0;
    this.push(this.pc); this.pc = 0x66;
    return 11;
  }

  irq(data = 0xff) {
    if (!this.iff1 || this.eiDelay) return 0;
    this.halted = false; this.iff1 = this.iff2 = 0;
    if (this.im === 2) { this.push(this.pc); this.pc = this.rd16((this.i << 8) | (data & 0xfe)); return 19; }
    this.push(this.pc); this.pc = this.im === 1 ? 0x38 : (data & 0x38); return 13;
  }

  // ---- execute one instruction, returns T-states
  step() {
    this.eiDelay = false;
    if (this.halted) { this.incR(); return 4; }
    this.incR();
    const op = this.fetch();
    if (op === 0xdd) return this.execIndexed(1);
    if (op === 0xfd) return this.execIndexed(2);
    if (op === 0xcb) return this.execCB();
    if (op === 0xed) return this.execED();
    return this.exec(op, 0);
  }

  execIndexed(idx) {
    this.incR();
    const op = this.fetch();
    if (op === 0xdd) { this.pc = (this.pc - 1) & 0xffff; return 4; }
    if (op === 0xfd) { this.pc = (this.pc - 1) & 0xffff; return 4; }
    if (op === 0xed) { return 4 + this.execED(); }
    if (op === 0xcb) {
      const ea = (this.getHL(idx) + this.fetchD()) & 0xffff;
      const op2 = this.fetch();
      return this.execCBmem(op2, ea, true);
    }
    return this.exec(op, idx);
  }

  // effective address for (HL) / (IX+d)
  ea(idx) { return idx === 0 ? this.hl : (this.getHL(idx) + this.fetchD()) & 0xffff; }

  exec(op, idx) {
    let cyc = CYC[op] + (idx ? 4 : 0);
    const x = op >> 6, y = (op >> 3) & 7, z = op & 7;

    if (x === 1) { // LD r,r'
      if (op === 0x76) { this.halted = true; return cyc; }
      if (y === 6) { const a = this.ea(idx); this.wr(a, this.getR(z, 0)); return cyc + (idx ? 8 : 0); }
      if (z === 6) { const a = this.ea(idx); this.setR(y, this.rd(a), 0); return cyc + (idx ? 8 : 0); }
      this.setR(y, this.getR(z, idx), idx); return cyc;
    }
    if (x === 2) { // ALU A,r
      if (z === 6) { const a = this.ea(idx); this.alu(y, this.rd(a)); return cyc + (idx ? 8 : 0); }
      this.alu(y, this.getR(z, idx)); return cyc;
    }

    switch (op) {
      case 0x00: return cyc;
      case 0x01: case 0x11: case 0x21: case 0x31: this.setRP(y >> 1, this.fetch16(), idx); return cyc;
      case 0x02: this.wr(this.bc, this.a); return cyc;
      case 0x12: this.wr(this.de, this.a); return cyc;
      case 0x0a: this.a = this.rd(this.bc); return cyc;
      case 0x1a: this.a = this.rd(this.de); return cyc;
      case 0x22: this.wr16(this.fetch16(), this.getHL(idx)); return cyc;
      case 0x2a: this.setHL(idx, this.rd16(this.fetch16())); return cyc;
      case 0x32: this.wr(this.fetch16(), this.a); return cyc;
      case 0x3a: this.a = this.rd(this.fetch16()); return cyc;
      case 0x03: case 0x13: case 0x23: case 0x33: this.setRP(y >> 1, this.getRP(y >> 1, idx) + 1, idx); return cyc;
      case 0x0b: case 0x1b: case 0x2b: case 0x3b: this.setRP(y >> 1, this.getRP(y >> 1, idx) - 1, idx); return cyc;
      case 0x09: case 0x19: case 0x29: case 0x39: this.setHL(idx, this.add16(this.getHL(idx), this.getRP(y >> 1, idx))); return cyc;
      case 0x04: case 0x0c: case 0x14: case 0x1c: case 0x24: case 0x2c: case 0x3c:
        this.setR(y, this.inc8(this.getR(y, idx)), idx); return cyc;
      case 0x05: case 0x0d: case 0x15: case 0x1d: case 0x25: case 0x2d: case 0x3d:
        this.setR(y, this.dec8(this.getR(y, idx)), idx); return cyc;
      case 0x34: { const a = this.ea(idx); this.wr(a, this.inc8(this.rd(a))); return cyc + (idx ? 8 : 0); }
      case 0x35: { const a = this.ea(idx); this.wr(a, this.dec8(this.rd(a))); return cyc + (idx ? 8 : 0); }
      case 0x06: case 0x0e: case 0x16: case 0x1e: case 0x26: case 0x2e: case 0x3e:
        this.setR(y, this.fetch(), idx); return cyc;
      case 0x36: { const a = this.ea(idx); this.wr(a, this.fetch()); return cyc + (idx ? 5 : 0); }
      case 0x07: { const c = this.a >> 7; this.a = ((this.a << 1) | c) & 0xff; this.f = (this.f & (FS | FZ | FP)) | (this.a & (F5 | F3)) | c; return cyc; }
      case 0x0f: { const c = this.a & 1; this.a = (this.a >> 1) | (c << 7); this.f = (this.f & (FS | FZ | FP)) | (this.a & (F5 | F3)) | c; return cyc; }
      case 0x17: { const c = this.a >> 7; this.a = ((this.a << 1) | (this.f & FC)) & 0xff; this.f = (this.f & (FS | FZ | FP)) | (this.a & (F5 | F3)) | c; return cyc; }
      case 0x1f: { const c = this.a & 1; this.a = (this.a >> 1) | ((this.f & FC) << 7); this.f = (this.f & (FS | FZ | FP)) | (this.a & (F5 | F3)) | c; return cyc; }
      case 0x08: { let t = this.a; this.a = this.a_; this.a_ = t; t = this.f; this.f = this.f_; this.f_ = t; return cyc; }
      case 0x10: { const d = this.fetchD(); this.b = (this.b - 1) & 0xff; if (this.b) { this.pc = (this.pc + d) & 0xffff; return 13; } return 8; }
      case 0x18: { const d = this.fetchD(); this.pc = (this.pc + d) & 0xffff; return cyc; }
      case 0x20: case 0x28: case 0x30: case 0x38: {
        const d = this.fetchD();
        if (this.cond(y - 4)) { this.pc = (this.pc + d) & 0xffff; return 12; }
        return 7;
      }
      case 0x27: this.daa(); return cyc;
      case 0x2f: this.a ^= 0xff; this.f = (this.f & (FS | FZ | FP | FC)) | FH | FN | (this.a & (F5 | F3)); return cyc;
      case 0x37: this.f = (this.f & (FS | FZ | FP)) | FC | (this.a & (F5 | F3)); return cyc;
      case 0x3f: { const c = this.f & FC; this.f = (this.f & (FS | FZ | FP)) | (c ? FH : FC) | (this.a & (F5 | F3)); return cyc; }

      // ---- x === 3
      case 0xc0: case 0xc8: case 0xd0: case 0xd8: case 0xe0: case 0xe8: case 0xf0: case 0xf8:
        if (this.cond(y)) { this.pc = this.pop(); return 11; } return 5;
      case 0xc1: case 0xd1: case 0xe1: this.setRP(y >> 1, this.pop(), idx); return cyc;
      case 0xf1: this.af = this.pop(); return cyc;
      case 0xc5: case 0xd5: case 0xe5: this.push(this.getRP(y >> 1, idx)); return cyc;
      case 0xf5: this.push(this.af); return cyc;
      case 0xc2: case 0xca: case 0xd2: case 0xda: case 0xe2: case 0xea: case 0xf2: case 0xfa: {
        const a = this.fetch16(); if (this.cond(y)) this.pc = a; return cyc;
      }
      case 0xc3: this.pc = this.fetch16(); return cyc;
      case 0xc4: case 0xcc: case 0xd4: case 0xdc: case 0xe4: case 0xec: case 0xf4: case 0xfc: {
        const a = this.fetch16(); if (this.cond(y)) { this.push(this.pc); this.pc = a; return 17; } return 10;
      }
      case 0xcd: { const a = this.fetch16(); this.push(this.pc); this.pc = a; return cyc; }
      case 0xc9: this.pc = this.pop(); return cyc;
      case 0xc6: case 0xce: case 0xd6: case 0xde: case 0xe6: case 0xee: case 0xf6: case 0xfe:
        this.alu(y, this.fetch()); return cyc;
      case 0xc7: case 0xcf: case 0xd7: case 0xdf: case 0xe7: case 0xef: case 0xf7: case 0xff:
        this.push(this.pc); this.pc = y * 8; return cyc;
      case 0xd3: { const p = this.fetch(); this.bus.output(p, this.a, (this.a << 8) | p); return cyc; }
      case 0xdb: { const p = this.fetch(); this.a = this.bus.input(p, (this.a << 8) | p) & 0xff; return cyc; }
      case 0xd9: {
        let t;
        t = this.b; this.b = this.b_; this.b_ = t; t = this.c; this.c = this.c_; this.c_ = t;
        t = this.d; this.d = this.d_; this.d_ = t; t = this.e; this.e = this.e_; this.e_ = t;
        t = this.h; this.h = this.h_; this.h_ = t; t = this.l; this.l = this.l_; this.l_ = t;
        return cyc;
      }
      case 0xe3: { const v = this.rd16(this.sp); this.wr16(this.sp, this.getHL(idx)); this.setHL(idx, v); return cyc; }
      case 0xe9: this.pc = this.getHL(idx); return cyc;
      case 0xeb: { const t = this.de; this.de = this.hl; this.hl = t; return cyc; }
      case 0xf3: this.iff1 = this.iff2 = 0; return cyc;
      case 0xfb: this.iff1 = this.iff2 = 1; this.eiDelay = true; return cyc;
      case 0xf9: this.sp = this.getHL(idx); return cyc;
    }
    return cyc;
  }

  execCB() {
    this.incR();
    const op = this.fetch();
    const z = op & 7;
    if (z === 6) return this.execCBmem(op, this.hl, false);
    const x = op >> 6, y = (op >> 3) & 7;
    let v = this.getR(z, 0);
    if (x === 0) this.setR(z, this.rot(y, v), 0);
    else if (x === 1) this.bitOp(y, v, v);
    else if (x === 2) this.setR(z, v & ~(1 << y), 0);
    else this.setR(z, v | (1 << y), 0);
    return 8;
  }

  bitOp(y, v, xy) {
    const r = v & (1 << y);
    this.f = (this.f & FC) | FH | (r ? 0 : FZ | FP) | (r & FS) | (xy & (F5 | F3));
  }

  execCBmem(op, ea, indexed) {
    const x = op >> 6, y = (op >> 3) & 7, z = op & 7;
    const v = this.rd(ea);
    let r;
    if (x === 1) { this.bitOp(y, v, ea >> 8); return indexed ? 20 : 12; }
    if (x === 0) r = this.rot(y, v);
    else if (x === 2) r = v & ~(1 << y);
    else r = v | (1 << y);
    this.wr(ea, r);
    if (indexed && z !== 6) this.setR(z, r, 0); // undocumented copy to register
    return indexed ? 23 : 15;
  }

  execED() {
    this.incR();
    const op = this.fetch();
    const x = op >> 6, y = (op >> 3) & 7, z = op & 7;
    if (x === 1) {
      switch (z) {
        case 0: { // IN r,(C)
          const v = this.bus.input(this.c, this.bc) & 0xff;
          if (y !== 6) this.setR(y, v, 0);
          this.f = (this.f & FC) | SZP[v];
          return 12;
        }
        case 1: this.bus.output(this.c, y === 6 ? 0 : this.getR(y, 0), this.bc); return 12;
        case 2: if (y & 1) this.adc16(this.getRP(y >> 1, 0)); else this.sbc16(this.getRP(y >> 1, 0)); return 15;
        case 3: {
          const a = this.fetch16();
          if (y & 1) this.setRP(y >> 1, this.rd16(a), 0); else this.wr16(a, this.getRP(y >> 1, 0));
          return 20;
        }
        case 4: { const v = this.a; this.a = 0; this.sub8(v, 0, true); return 8; } // NEG
        case 5: this.iff1 = this.iff2; this.pc = this.pop(); if (this.bus.retn && y !== 1) this.bus.retn(); return 14; // RETN/RETI
        case 6: this.im = [0, 0, 1, 2, 0, 0, 1, 2][y]; return 8;
        case 7:
          switch (y) {
            case 0: this.i = this.a; return 9;
            case 1: this.r = this.a; return 9;
            case 2: this.a = this.i; this.f = (this.f & FC) | SZ[this.a] | (this.iff2 ? FP : 0); return 9;
            case 3: this.a = this.r; this.f = (this.f & FC) | SZ[this.a] | (this.iff2 ? FP : 0); return 9;
            case 4: { // RRD
              const m = this.rd(this.hl);
              this.wr(this.hl, ((this.a << 4) | (m >> 4)) & 0xff);
              this.a = (this.a & 0xf0) | (m & 0x0f);
              this.f = (this.f & FC) | SZP[this.a]; return 18;
            }
            case 5: { // RLD
              const m = this.rd(this.hl);
              this.wr(this.hl, ((m << 4) | (this.a & 0x0f)) & 0xff);
              this.a = (this.a & 0xf0) | (m >> 4);
              this.f = (this.f & FC) | SZP[this.a]; return 18;
            }
            default: return 8;
          }
      }
    }
    if (x === 2 && y >= 4 && z <= 3) return this.blockOp(y, z);
    return 8; // NOP (incluso ED FE "patch" del core originale)
  }

  blockOp(y, z) {
    const inc = (y & 1) ? -1 : 1, rep = y >= 6;
    if (z === 0) { // LDI/LDD/LDIR/LDDR
      const v = this.rd(this.hl);
      this.wr(this.de, v);
      this.hl = this.hl + inc; this.de = this.de + inc; this.bc = this.bc - 1;
      const n = (v + this.a) & 0xff;
      this.f = (this.f & (FS | FZ | FC)) | (this.bc ? FP : 0) | (n & F3) | ((n << 4) & F5);
      if (rep && this.bc) { this.pc = (this.pc - 2) & 0xffff; return 21; }
      return 16;
    }
    if (z === 1) { // CPI/CPD/CPIR/CPDR
      const v = this.rd(this.hl), r = (this.a - v) & 0xff;
      const h = (this.a ^ v ^ r) & FH;
      this.hl = this.hl + inc; this.bc = this.bc - 1;
      const n = (r - (h ? 1 : 0)) & 0xff;
      this.f = (this.f & FC) | FN | h | (SZ[r] & (FS | FZ)) | (this.bc ? FP : 0) | (n & F3) | ((n << 4) & F5);
      if (rep && this.bc && r !== 0) { this.pc = (this.pc - 2) & 0xffff; return 21; }
      return 16;
    }
    if (z === 2) { // INI/IND/INIR/INDR
      const v = this.bus.input(this.c, this.bc) & 0xff;
      this.wr(this.hl, v);
      this.hl = this.hl + inc; this.b = (this.b - 1) & 0xff;
      this.f = SZ[this.b] | FN;
      if (rep && this.b) { this.pc = (this.pc - 2) & 0xffff; return 21; }
      return 16;
    }
    // OUTI/OUTD/OTIR/OTDR
    const v = this.rd(this.hl);
    this.b = (this.b - 1) & 0xff;
    this.bus.output(this.c, v, this.bc);
    this.hl = this.hl + inc;
    this.f = SZ[this.b] | FN;
    if (rep && this.b) { this.pc = (this.pc - 2) & 0xffff; return 21; }
    return 16;
  }
}

if (typeof module !== 'undefined') module.exports = { Z80 };
