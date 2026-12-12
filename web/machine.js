// Hardware del computer Z80 Nuova Elettronica, ricalcato su emul.c (A. Breschi, 1998-2007).
'use strict';

const CPU_MOD = 3859000.0; // 4K / Caterpillar / Basic
const CPU_NOR = 1920000.0; // 1K monitor
const REAL_CLOCK = 1000000; // clock della scheda CPU originale

const ROMS = [
  { id: 'cpu1k', name: 'N.E. 1K Monitor', file: 'CPU1K.BIN', base: 0x8000, clock: CPU_NOR, conf: 0, video: false },
  { id: 'cater', name: '4K Loader + Caterpillar', file: 'caterpil.bin', base: 0x8000, clock: CPU_MOD, conf: 0, video: true },
  { id: 'cpu4k', name: '4K Loader', file: 'CPU4K.BIN', base: 0x8000, clock: CPU_MOD, conf: 0, video: true },
  { id: 'basic', name: 'Basic 16K', file: 'basic16.bin', base: 0x0000, clock: CPU_MOD, conf: 1, video: true },
  // Interfaccia floppy LX.390: EPROM 390 ("MONITOR V1.0") a F000h, prende il controllo all'accensione.
  // Il monitor 1K resta a 8000h. Legge settori da 128 byte (dischi tipo CH71).
  { id: 'ep390', name: 'EPROM 390 (floppy)', file: 'ep390.bin', base: 0xf000, clock: CPU_MOD, conf: 0, video: true, start: 0xf000, extra: [['cpu1k', 0x8000]] },
  // EPROM 1390 "BOOTSTRAPPING VERSION 1.0" per NE-DOS 1.0/1.5: a F000h, tutta la memoria restante è RAM.
  { id: 'ep1390', name: 'EPROM 1390 (NE-DOS)', file: 'ep1390.bin', base: 0xf000, clock: CPU_MOD, conf: 2, video: true, start: 0xf000 },
  // Scheda video grafica LX.529 (80×24, grafica 320×144) con EPROM 2390 "GRAFIC - MONITOR 1.0" per NE-DOS G.1.
  { id: 'ep2390', name: 'EPROM 2390 (NE-DOS G + LX.529)', file: 'ep2390.bin', base: 0xf000, clock: CPU_MOD, conf: 2, video: true, start: 0xf000, lx529: true },
  // EPROM 683 "NEW FIRMWARE Vers. H rev 4.8" per il sistema operativo SONE: 2 KB a F000h, scheda grafica LX.529,
  // floppy FD1771; supporta anche un disco rigido (porte B8h-BAh, non emulato: si avvia da floppy con il tasto F).
  { id: 'ep683', name: 'EPROM 683 (SONE + LX.529)', file: 'ep683.bin', base: 0xf000, clock: CPU_MOD, conf: 2, video: true, start: 0xf000, lx529: true },
];

class NEMachine {
  constructor(Z80cls) {
    this.mem = new Uint8Array(0x10000);
    this.disp7 = new Uint8Array(8);
    this.conf = 0;
    this.vertTrace = 0;
    this.keyScan = 0x80;   // tasto ASCII premuto (0x80 = nessuno)
    this.keyCtn = 0;       // contatore 7 bit (avanza ogni 3 ms)
    this.cntKey = 0;       // contatore scansione tastiera esadecimale (ogni 1 ms)
    this.hexKeyPort = 0x80;
    this.hexPressed = new Set(); // codici 0..15 premuti
    this.ctrl = false;
    this.nmiArmed = -1;
    this.cpu = new Z80cls({
      read: (a) => this.mem[a],
      write: (a, v) => this.wrmem(a, v),
      input: (p) => this.in(p & 0xff),
      output: (p, v) => this.out(p & 0xff, v),
    });
    this.tAcc1ms = 0; this.tAcc3ms = 0; this.cycles = 0;
  }

  load(romIndex, data, extras) {
    const r = ROMS[romIndex];
    this.rom = r; this.romData = data;
    this.remA = false; // all'accensione il motore del registratore è fermo
    this.mem.fill(0);
    this.mem.set(data, r.base);
    // altre EPROM montate insieme (es. monitor 1K con la EPROM 390)
    if (extras) for (const [bytes, base] of extras) this.mem.set(bytes, base);
    this.romHigh = r.base >= 0xc000 ? [r.base, r.base + data.length - 1] : null;
    this.conf = r.conf;
    // Il ciclo principale di emul.c esegue NumStatiT = clock*4ms T-states, poi UpdateVideo()
    // chiama vsync(): quindi 4 ms di CPU per ogni quadro VGA (60 Hz). I timer (1 ms / 3 ms)
    // invece giravano in tempo reale. Velocità effettiva = clock * 0.004 * 60 (~0,93 MHz con le 4K).
    // La scheda CPU reale andava a 1 MHz: usiamo quello per tutte le ROM.
    this.hz = REAL_CLOCK;
    if (r.video && r.conf === 0) this.mem[0x8003] = 0xc9; // "Hack Vertical Retrace" di emul.c
    this.reset();
  }

  reset() {
    if (this.vg) this.vg.reset();
    this.videoUsed = !!(this.rom && this.rom.video);
    this.asciiPolled = -1e12;
    if (this.conf === 0 && !(this.rom && this.rom.start !== undefined)) {
      this.mem[0] = this.mem[0x8000]; this.mem[1] = this.mem[0x8001]; this.mem[2] = this.mem[0x8002];
    }
    this.cpu.reset();
    this.cpu.pc = (this.rom && this.rom.start !== undefined) ? this.rom.start : 0;
  }

  wrmem(a, v) {
    if (this.romHigh && a >= this.romHigh[0] && a <= this.romHigh[1]) return; // EPROM alta (es. 390 a F000h)
    if (this.conf === 0) { if (a >= 0x8000 && a <= 0xa000) return; }
    else if (this.conf === 1) { if (a <= 0x4000) return; }
    // conf 2: solo la EPROM alta è protetta
    if (a >= 0xec00 && a <= 0xedff && !(this.rom && this.rom.lx529)) this.videoUsed = true; // un programma usa la scheda video
    this.mem[a] = v;
  }

  in(port) {
    if (port === 0xeb) {
      if (this.vertTrace === 1) { this.vertTrace = 0; return 0x80; }
      this.vertTrace = 1; return 0x00;
    }
    if (port === 0xea) {
      this.asciiPolled = this.cycles; // il programma sta leggendo la tastiera ASCII
      // Tastiera LX.387 (encoder KR-2376/AY-5-2376): D0-D6 = codice, bit 7 = STROBE,
      // che resta alto finché il tasto è premuto (il Loader 4K ci costruisce la ripetizione,
      // il BASIC aspetta il rilascio tra un carattere e l'altro).
      // Senza tasti premuti restituiamo il contatore a 7 bit di emul.c (bit 7 = 0).
      if (this.keyScan === 0x80) return this.keyCtn;
      return this.keyScan | 0x80;
    }
    if (port === 0xf0) return this.hexKeyPort;
    if (port >= 0xd0 && port <= 0xd7 && this.fdc) return this.fdc.in(port); // floppy LX.390
    if (port >= 0xb8 && port <= 0xbf) return 0xff; // interfaccia disco rigido (EPROM 683) non collegata: bus flottante
    if (port >= 0x80 && port <= 0x8f && this.vg && this.rom && this.rom.lx529) return this.vg.in(port); // video LX.529
    if (this.tape) {
      const t = this.tape;
      if (port === 0xef) return (this.tapeReady() ? 0x10 : 0x00) | 0x08;
      if (port === 0xee) {
        if (!this.tapeReady()) return 0xff;
        this.tapeRead++;
        return t.data[t.pos++];
      }
    }
    return 0x00;
  }

  out(port, v) {
    if (port >= 0xf0 && port <= 0xf7) this.disp7[port - 0xf0] = v;
    if (port >= 0xd0 && port <= 0xd7 && this.fdc) this.fdc.out(port, v);
    if (port >= 0x80 && port <= 0x8f && this.vg && this.rom && this.rom.lx529) this.vg.out(port, v);
    if (port === 0xee && this.tape) (this.tapeOut || (this.tapeOut = [])).push(v); // registrazione
    if (port === 0xef) this.tapeRemote(v); // relè REM dei registratori (IC4 74LS175)
  }

  // Tastiera esadecimale sulla porta F0: bit 0-3 = tasto, bit 4 = CTRL, bit 7 = 0 se il tasto è premuto.
  // emul.c usava un contatore di scansione a 1 ms (un tasto alla volta, giro di 16 ms): con il clock
  // a 3,86 MHz l'attesa di rilascio del monitor 1K (~1100 letture) dura meno di un giro e un tasto
  // tenuto premuto veniva ripetuto. Ora, finché un tasto è premuto, la porta lo segnala sempre;
  // senza tasti il contatore continua a girare come nell'originale (bit 7 = 1).
  hexScan() {
    this.cntKey = (this.cntKey + 1) & 0x0f;
    let p;
    if (this.hexPressed.size) { let k = 0; while (!this.hexPressed.has(k)) k++; p = k; }
    else p = this.cntKey | 0x80;
    if (this.ctrl) p |= 0x10; else p &= ~0x10;
    this.hexKeyPort = p;
  }

  // ---- Cassetta LX.385 (UART CDP1854 sulle porte EE/EF), come la usa il monitor 1K:
  //   IN  EF: bit 4 = byte ricevuto pronto, bit 3 = trasmettitore libero, bit 0-2 = errori
  //   IN  EE: byte ricevuto        OUT EE: byte da registrare        OUT EF: controllo/motore
  // Il nastro è "istantaneo": ogni byte è pronto appena il programma lo chiede.
  // In più, con la cassetta inserita, la pausa di avvio del motore (CALL 80E3h, ~9 s a 1 MHz)
  // viene saltata. Tutto il resto lo fanno le routine originali (CTRL+6 del monitor, caricatori su nastro).
  // BREAK della tastiera LX.387 (i due tasti in serie vanno alla linea NMI)
  nmi() { this.cpu.nmi(); }

  // ---- Nastro "reale": il motore del registratore è comandato dal REM.
  // Scheda LX.385 (schema fig. 2, rivista n. 70): IC4 74LS175 è scritto con OUT EF e i suoi flip-flop
  // eccitano i relè REM, ATTIVI BASSI. Dal monitor 1K: CTRL+6 -> OUT 18h (entrambi fermi, prompt "b");
  // tasto A -> OUT 10h (bit 3 = 0: registratore A), tasto B -> OUT 08h (bit 4 = 0: registratore B);
  // a fine caricamento 18h. Il caricatore del BASIC usa 10h/11h = registratore A.
  // Il registratore emulato è il registratore A: scorre solo con il suo relè chiuso (bit 3 = 0).
  // times[k] = istante (s, sul nastro) in cui il byte k è completo. Se un programma non usa mai il relè,
  // il nastro parte alla prima lettura della UART (come un registratore lasciato in PLAY senza REM).
  insertTape(bytes, times) {
    this.tape = { data: bytes, pos: 0, times: times || null, time: 0, rolling: false, last: this.cycles, relaySeen: false };
    this.tapeRead = 0;
  }
  ejectTape() { this.setTapeRolling(false); this.tape = null; }
  rewindTape() { if (this.tape) { this.setTapeRolling(false); this.tape.pos = 0; this.tape.time = 0; } }
  tapeAdvance() {
    const t = this.tape; if (!t) return;
    if (t.rolling) t.time += (this.cycles - t.last) / this.hz;
    t.last = this.cycles;
  }
  setTapeRolling(on) {
    const t = this.tape; if (!t) return;
    this.tapeAdvance();
    if (on === t.rolling) return;
    t.rolling = on;
    if (!this.tapeReal) return;
    if (on) { if (this.onTapePlay) this.onTapePlay(t.time); }
    else if (this.onTapeStop) this.onTapeStop();
  }
  tapeRemote(v) { // OUT EF: bit 3 = 0 -> relè del registratore A chiuso (bit 4 = 0 -> registratore B)
    this.remA = (v & 0x08) === 0; // stato del relè REM del registratore A (anche senza cassetta)
    if (!this.tape) return;
    this.tape.relaySeen = true;
    this.setTapeRolling((v & 0x08) === 0);
  }
  tapeReady() {
    const t = this.tape;
    if (t.pos >= t.data.length) return false;
    if (t.relaySeen && !t.rolling) return false; // motore del registratore A fermo: niente dati (anche col nastro veloce)
    if (!this.tapeReal || !t.times) return true;
    if (!t.relaySeen && !t.rolling) { // nessun REM: parte alla prima lettura, poco prima del byte che serve
      t.time = Math.max(t.time, t.pos ? t.times[t.pos - 1] + 0.05 : 0);
      this.setTapeRolling(true);
    }
    this.tapeAdvance();
    return t.time >= t.times[t.pos];
  }

  // Esegue 'ms' millisecondi reali di emulazione
  run(ms) {
    const perMs = this.hz / 1000;
    let budget = perMs * ms;
    const cpu = this.cpu;
    const hook1K = this.rom && (this.rom.id === 'cpu1k' || this.rom.id === 'ep390');
    while (budget > 0) {
      if (hook1K && cpu.pc === 0x80e3 && this.tape && !this.tapeReal) { cpu.pc = cpu.pop(); continue; } // motore istantaneo
      const t = cpu.step();
      budget -= t; this.cycles += t;
      this.tAcc1ms += t;
      if (this.tAcc1ms >= perMs) { this.tAcc1ms -= perMs; this.hexScan(); this.tAcc3ms++; if (this.tAcc3ms >= 3) { this.tAcc3ms = 0; this.keyCtn = (this.keyCtn + 1) & 0x7f; } }
    }
  }
}

if (typeof module !== 'undefined') module.exports = { NEMachine, ROMS };
