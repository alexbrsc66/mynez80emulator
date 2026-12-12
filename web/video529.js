// Scheda video grafica LX.529 (Nuova Elettronica n. 84/85, schema n. 86/87).
// CRT controller SY6545A-1, 8 KB di RAM video propria (4 × 2 KB: RAM0 carattere, RAM1/RAM2 grafica,
// RAM3 attributi), generatore di caratteri in EPROM 529 (00h-7Fh) e 530 (80h-FFh), 3 Z80 PIO.
//
// Porte:  80h/82h PIO0-A RAM0 dati/controllo   81h/83h PIO0-B stampante
//         84h/86h PIO1-A RAM1                  85h/87h PIO1-B tastiera (negata, bit 7 = strobe)
//         88h/8Ah PIO2-A RAM2                  89h/8Bh PIO2-B bit0 BUSY stampante, bit1 40/80 colonne
//         8Ch SY6545 indirizzo/stato           8Dh SY6545 dati (R31 = aggiornamento RAM video)
//         8Eh RAM3 attributi                   8Fh beep
// Accesso alla RAM video "trasparente": l'indirizzo sta in R18/R19; un accesso a R31 scrive nella RAM
// la parola latch (RAM0..RAM3) e passa alla cella successiva.
// Attributi RAM3 (attivi bassi): bit0 lampeggio, bit1 reverse, bit2 sottolineato, bit3 doppia luminosità,
// bit4 = 0 cella grafica (24 punti presi da RAM0, RAM1, RAM2).
'use strict';

class LX529 {
  constructor(machine, chargen529, chargen530) {
    this.m = machine;
    this.ram = [new Uint8Array(2048), new Uint8Array(2048), new Uint8Array(2048), new Uint8Array(2048)];
    this.cg = new Uint8Array(4096);
    this.cg.set(chargen529, 0); this.cg.set(chargen530, 2048);
    this.reset();
  }
  reset() {
    this.reg = new Uint8Array(32);
    this.reg[1] = 80; this.reg[6] = 24; this.reg[9] = 11;
    this.areg = 0; this.upd = 0;
    this.latch = [0x20, 0, 0, 0xff]; this.dirty = false;
    this.pioB2 = 0; this.beepOn = false;
    for (const r of this.ram) r.fill(0);
    this.ram[0].fill(0x20); this.ram[3].fill(0xff);
    this.used = false;
  }
  // Cicalino LX.530 (schema fig. 4, rivista n. 86/87): l'accesso a 8Fh innesca IC1, NE555 monostabile
  // con R1 = 100k e C2 = 1 µF -> T = 1,1·R1·C2 ≈ 0,11 s (non riarmabile: gli impulsi durante T sono ignorati).
  // IC1 abilita IC2, NE555 astabile con R2 = 10k, R3 = 68k, C4 = 10 nF -> f = 1,44/((R2+2·R3)·C4) ≈ 986 Hz.
  beep() {
    if (this.beeping) return;                       // monostabile già attivo
    this.beepUntil = this.m.cycles + this.m.hz * 0.11;
    this.beepCount = (this.beepCount || 0) + 1;
  }
  get beeping() { return !!this.beepUntil && this.m.cycles < this.beepUntil; }
  get cols() { return this.reg[1] || 80; }
  get rows() { return this.reg[6] || 24; }
  get wide() { return !!(this.pioB2 & 0x02); } // 40 colonne: punti larghi il doppio

  in(port) {
    switch (port) {
      case 0x8c: { // stato: bit 7 = pronto per l'aggiornamento, bit 5 = ritraccia verticale
        const frame = this.m.hz / 50, vb = (this.m.cycles % frame) < frame * 0.08;
        return 0x80 | (vb ? 0x20 : 0);
      }
      case 0x8d: return (this.areg >= 14 && this.areg <= 17) ? this.reg[this.areg] : 0;
      case 0x80: return this.ram[0][this.upd];
      case 0x84: return this.ram[1][this.upd];
      case 0x88: return this.ram[2][this.upd];
      case 0x8e: return this.ram[3][this.upd];
      case 0x85: { // tastiera LX.387 sul PIO1-B, ingresso negato
        this.m.asciiPolled = this.m.cycles;
        const v = this.m.keyScan === 0x80 ? this.m.keyCtn : (this.m.keyScan | 0x80);
        return (~v) & 0xff;
      }
      case 0x89: return this.pioB2 & 0xfe; // BUSY stampante = 0
      case 0x8f: this.beep(); return 0xff; // qualunque accesso a 8Fh fa scattare il cicalino LX.530
      default: return 0xff;
    }
  }

  out(port, v) {
    switch (port) {
      case 0x8c: this.areg = v & 0x1f; break;
      case 0x8d:
        if (this.areg === 31) { // aggiornamento della RAM video
          if (this.dirty) { for (let i = 0; i < 4; i++) this.ram[i][this.upd] = this.latch[i]; this.dirty = false; this.used = true; }
          this.upd = (this.upd + 1) & 0x7ff;
          this.reg[18] = (this.upd >> 8) & 0x3f; this.reg[19] = this.upd & 0xff;
        } else {
          this.reg[this.areg] = v;
          if (this.areg === 18 || this.areg === 19) this.upd = ((this.reg[18] << 8) | this.reg[19]) & 0x7ff;
          this.used = true;
        }
        break;
      case 0x80: this.latch[0] = v; this.dirty = true; break;
      case 0x84: this.latch[1] = v; this.dirty = true; break;
      case 0x88: this.latch[2] = v; this.dirty = true; break;
      case 0x8e: this.latch[3] = v; this.dirty = true; break;
      case 0x89: this.pioB2 = v; break;
      case 0x8f: this.beep(); break;
      default: break; // controllo dei PIO e stampante: ignorati
    }
  }

  // Disegna lo schermo in un buffer di intensità (0 spento, 1 normale, 2 intensificato).
  // Restituisce {w, h} in punti: ogni carattere è 8×12 (16×12 a 40 colonne).
  render(buf, W, blinkOn, ox = 0, oy = 0) {
    const cols = Math.min(this.cols, 80), rows = Math.min(this.rows, 24);
    const cw = this.wide ? 16 : 8, start = ((this.reg[12] << 8) | this.reg[13]) & 0x7ff;
    const cur = ((this.reg[14] << 8) | this.reg[15]) & 0x7ff;
    const cs = this.reg[10] & 0x1f, ce = this.reg[11] & 0x1f, cmode = this.reg[10] & 0x60;
    const curVisible = cmode !== 0x20 && (cmode === 0x00 || blinkOn);
    const r0 = this.ram[0], r1 = this.ram[1], r2 = this.ram[2], r3 = this.ram[3], cg = this.cg;
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const a = (start + row * this.cols + col) & 0x7ff;
        const at = r3[a];
        const inten = (at & 0x08) ? 1 : 2;
        const x0 = ox + col * cw, y0 = oy + row * 12;
        for (let line = 0; line < 12; line++) {
          let bits;
          if (!(at & 0x10)) { // cella grafica: 4×6 punti, ognuno 2×2
            const pr = line >> 1, word = [r0[a], r1[a], r2[a]][pr >> 1], nib = (pr & 1) ? (word >> 4) : (word & 0x0f);
            bits = 0;
            for (let k = 0; k < 4; k++) if (nib & (1 << k)) bits |= 0xc0 >> (k * 2);
          } else {
            bits = cg[r0[a] * 16 + line];
            if (!(at & 0x04) && line === 11) bits = 0xff;      // sottolineato
            if (!(at & 0x01) && !blinkOn) bits = 0;            // lampeggio
            if (!(at & 0x02)) bits ^= 0xff;                    // reverse
          }
          if (a === cur && curVisible && line >= cs && line <= ce) bits ^= 0xff;
          if (!bits) continue;
          const base = (y0 + line) * W + x0;
          for (let b = 0; b < 8; b++) if (bits & (0x80 >> b)) {
            if (cw === 8) buf[base + b] = inten; else { buf[base + b * 2] = inten; buf[base + b * 2 + 1] = inten; }
          }
        }
      }
    }
    return { w: cols * cw, h: rows * 12 };
  }
}

if (typeof module !== 'undefined') module.exports = { LX529 };
