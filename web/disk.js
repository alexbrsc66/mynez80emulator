// Interfaccia floppy LX.390: controller Western Digital FD1771 (FM, singola densità)
// e lettura delle immagini disco DMK / IMD pubblicate su z80ne.com.
//
// Porte (ricavate dal codice delle EPROM 390 e 1390):
//   D0  comando (scrittura) / stato (lettura)
//   D1  registro traccia       D2  registro settore
//   D3, D7  registro dati      D6  selezione drive (bit n = drive n, 0 = nessuno)
// Il bus del FD1771 è invertito e la scheda lo re-inverte con i 74LS240: il programma vede i valori normali.
'use strict';

const DAM_TYPE = { 0xfb: 0x00, 0xfa: 0x20, 0xf9: 0x40, 0xf8: 0x60 }; // bit 5-6 dello stato in lettura

// ---------------------------------------------------------------- immagini disco
// Disco = { name, tracks: [ [ {track, side, sector, n, dam, data:Uint8Array}, ... ] ], writeProtect, dirty }

function parseDMK(buf, name) {
  const d = new Uint8Array(buf);
  if (d.length < 16) return null;
  const wp = d[0] === 0xff, ntracks = d[1], tlen = d[2] | (d[3] << 8), flags = d[4];
  const sides = (flags & 0x10) ? 1 : 2, sdOnly = !!(flags & 0x40);
  if (!ntracks || tlen < 128 || 16 + ntracks * sides * tlen > d.length + tlen) return null;
  const tracks = [];
  for (let t = 0; t < ntracks; t++) {
    const list = [];
    for (let s = 0; s < sides; s++) {
      const base = 16 + (t * sides + s) * tlen;
      if (base + tlen > d.length) continue;
      for (let i = 0; i < 64; i++) {
        const p = d[base + i * 2] | (d[base + i * 2 + 1] << 8);
        if (!p) break;
        const off = p & 0x3fff, dd = !!(p & 0x8000);
        const step = (dd || sdOnly) ? 1 : 2;
        const at = (k) => d[base + off + k * step];
        if (at(0) !== 0xfe) continue;
        const id = { track: at(1), side: at(2), sector: at(3), n: at(4) & 3, rawN: at(4) };
        // cerca il marcatore dati (F8-FB) dopo il campo ID
        let k = 7, dam = 0;
        for (; k < 7 + 60; k++) { const b = at(k); if (b >= 0xf8 && b <= 0xfb) { dam = b; break; } }
        if (!dam) continue;
        const size = 128 << id.n, data = new Uint8Array(size);
        for (let j = 0; j < size; j++) data[j] = at(k + 1 + j);
        list.push({ ...id, dam, data });
      }
    }
    tracks.push(list);
  }
  return { name, tracks, writeProtect: wp, dirty: false };
}

function parseIMD(buf, name) {
  const d = new Uint8Array(buf);
  if (String.fromCharCode(d[0], d[1], d[2]) !== 'IMD') return null;
  let p = d.indexOf(0x1a); if (p < 0) return null;
  const comment = new TextDecoder('latin1').decode(d.subarray(0, p));
  p++;
  const tracks = [];
  while (p + 5 <= d.length) {
    const mode = d[p], cyl = d[p + 1], head = d[p + 2], ns = d[p + 3], sz = d[p + 4]; p += 5;
    const smap = d.subarray(p, p + ns); p += ns;
    let cmap = null, hmap = null;
    if (head & 0x80) { cmap = d.subarray(p, p + ns); p += ns; }
    if (head & 0x40) { hmap = d.subarray(p, p + ns); p += ns; }
    const size = 128 << sz;
    const list = tracks[cyl] || (tracks[cyl] = []);
    for (let i = 0; i < ns; i++) {
      const type = d[p++];
      if (type === 0 || type > 8) continue; // settore non disponibile
      const data = new Uint8Array(size);
      if (type & 1) { data.set(d.subarray(p, p + size)); p += size; } else { data.fill(d[p]); p += 1; }
      const deleted = type === 3 || type === 4 || type === 7 || type === 8;
      // ImageDisk (controller PC) salva sia FA sia F8 come "cancellato"; NE-DOS usa FA per la
      // directory (come il TRS-80 Model I con lo stesso FD1771): lo riconvertiamo in FA.
      list.push({ track: cmap ? cmap[i] : cyl, side: hmap ? hmap[i] : (head & 1), sector: smap[i], n: sz & 3, dam: deleted ? 0xfa : 0xfb, data });
    }
    void mode;
  }
  for (let i = 0; i < tracks.length; i++) if (!tracks[i]) tracks[i] = [];
  return { name, tracks, writeProtect: false, dirty: false, comment };
}

function parseDisk(buf, name) {
  const head = new Uint8Array(buf, 0, Math.min(3, buf.byteLength));
  if (String.fromCharCode(...head) === 'IMD') return parseIMD(buf, name);
  return parseDMK(buf, name);
}

// Disco vuoto non formattato (per formattarlo dal DOS)
function blankDisk(name, ntracks = 40) {
  return { name, tracks: Array.from({ length: ntracks }, () => []), writeProtect: false, dirty: true };
}

// Esporta in DMK (singola faccia, singola densità con byte raddoppiati, come i DMK di z80ne.com)
function crc16(bytes, crc = 0xffff) {
  for (const b of bytes) { crc ^= b << 8; for (let i = 0; i < 8; i++) crc = (crc & 0x8000) ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff; }
  return crc;
}
function exportDMK(disk) {
  const tlen = 0x1980, nt = disk.tracks.length;
  const out = new Uint8Array(16 + nt * tlen);
  out[0] = disk.writeProtect ? 0xff : 0; out[1] = nt; out[2] = tlen & 0xff; out[3] = tlen >> 8; out[4] = 0x10;
  for (let t = 0; t < nt; t++) {
    const base = 16 + t * tlen; let pos = 128, idx = 0;
    const put = (b) => { if (pos + 2 <= tlen) { out[base + pos] = b; out[base + pos + 1] = b; pos += 2; } };
    for (let i = 0; i < 16; i++) put(0xff);
    for (const s of disk.tracks[t]) {
      for (let i = 0; i < 6; i++) put(0);
      const ptr = pos; const id = [0xfe, s.track, s.side, s.sector, s.n];
      id.forEach(put); const c1 = crc16(id); put(c1 >> 8); put(c1 & 0xff);
      for (let i = 0; i < 11; i++) put(0xff); for (let i = 0; i < 6; i++) put(0);
      put(s.dam); s.data.forEach(put); const c2 = crc16([s.dam, ...s.data]); put(c2 >> 8); put(c2 & 0xff);
      for (let i = 0; i < 12; i++) put(0xff);
      if (idx < 64) { out[base + idx * 2] = ptr & 0xff; out[base + idx * 2 + 1] = (ptr >> 8) & 0x3f; idx++; }
    }
    while (pos + 2 <= tlen) put(0xff);
  }
  return out;
}

// ---------------------------------------------------------------- FD1771
class FD1771 {
  constructor(machine) {
    this.m = machine;
    this.drives = [null, null, null, null];
    this.head = [0, 0, 0, 0];
    this.sel = -1; this.lastSel = -1; this.motorUntil = 0; this.realTime = true;
    this.reset();
  }
  reset() {
    this.track = 0; this.sector = 1; this.data = 0; this.status = 0; this.cmd = 0;
    this.mode = 'idle'; this.buf = null; this.idx = 0; this.dir = 1; this.typeI = true; this.cur = null;
    this.idRot = 0; this.wtrack = null; this.activity = 0;
    this.busyUntil = 0; this.firstAt = 0;
  }
  insert(n, disk) { this.drives[n] = disk; }
  eject(n) { this.drives[n] = null; }
  // Il motore resta acceso ~3 s dopo l'ultima selezione: nel frattempo il drive risulta pronto
  // (altrimenti il DOS rifà l'attesa di avvio motore a ogni settore).
  get unit() {
    if (this.sel >= 0) return this.sel;
    return (this.lastSel >= 0 && this.m.cycles < this.motorUntil) ? this.lastSel : -1;
  }
  get disk() { const u = this.unit; return u >= 0 ? this.drives[u] : null; }
  get motorOn() { return !!this.disk; } // motore acceso (selezionato o nei 3 s successivi) con disco inserito

  // ---- tempi del drive: 300 giri/min (200 ms a giro), FM singola densità = 125 kbit/s -> 64 µs a byte
  // realTime = false: accesso istantaneo (nessuna attesa di passi, rotazione o byte)
  get now() { return this.m.cycles; }
  ms(x) { return this.realTime ? this.m.hz * x / 1000 : 0; }
  get byteT() { return this.realTime ? this.m.hz * 64e-6 : 0; }
  // attesa perché il settore numero i (di n sulla traccia) arrivi sotto la testina
  latency(i, n) {
    if (!this.realTime) return 0;
    const rev = this.ms(200), pos = (this.now % rev) / rev;
    const target = n ? i / n : 0;
    return ((target - pos + 1) % 1) * rev + this.ms(1);
  }
  latencyTo(sec) {
    const list = (this.disk && this.disk.tracks[this.head[this.unit]]) || [];
    return this.latency(Math.max(0, list.indexOf(sec)), list.length);
  }

  indexPulse() { const rev = this.m.hz * 0.2; return (this.m.cycles % rev) < this.m.hz * 0.004; }

  readStatus() {
    this.checkSectorEnd();
    const disk = this.disk, now = this.now;
    let s = this.status & 0x7c;
    if (this.mode !== 'idle') { // trasferimento in corso: occupato, DRQ quando il byte è sotto la testina
      s |= 0x01;
      if (now >= this.firstAt + this.idx * this.byteT) s |= 0x02;
    } else if (now < this.busyUntil) s |= 0x01;
    if (!disk) s |= 0x80; // non pronto
    if (this.typeI) {
      s &= ~0x46;
      if (disk) {
        if (this.head[this.unit] === 0) s |= 0x04;
        if (this.indexPulse()) s |= 0x02;
        if (disk.writeProtect) s |= 0x40;
      }
    }
    return s;
  }

  // Lunghezza del settore per il comando: con il bit b (08h) a 1 formato IBM (128/256/512/1024 byte),
  // con b a 0 formato "non IBM": 16 × byte di lunghezza dell'ID (0 = 4096). SONE lo usa per leggere un
  // settore chiave di 16 byte (traccia 1, settore 30) come protezione del disco.
  secLen(s) {
    if (this.cmd & 0x08) return s.data.length;
    const raw = s.rawN !== undefined ? s.rawN : s.n;
    return raw === 0 ? 4096 : raw * 16;
  }
  sectorView(s) {
    const len = this.secLen(s);
    if (len <= s.data.length) return s.data.subarray(0, len);
    const b = new Uint8Array(len); b.set(s.data); return b;
  }
  // Se il programma smette di leggere/scrivere, il settore passa comunque sotto la testina:
  // il comando finisce da solo con "dato perso" (bit 2), come sul FD1771.
  checkSectorEnd() {
    const realByte = this.m.hz * 64e-6;
    if (this.mode === 'wtrack') { // la formattazione finisce comunque al successivo impulso di indice
      if (this.m.cycles > this.firstAt + 3125 * realByte + this.m.hz * 0.002) this.finishWriteTrack();
      return;
    }
    if (this.mode !== 'read' && this.mode !== 'write') return;
    const endAt = this.firstAt + this.buf.length * realByte + this.m.hz * 0.002;
    if (this.m.cycles > endAt && this.idx < this.buf.length) {
      this.status = (this.status & 0x60) | 0x04; this.mode = 'idle'; this.busyUntil = 0;
    }
  }

  findSector() {
    const disk = this.disk; if (!disk) return null;
    const list = disk.tracks[this.head[this.unit]] || [];
    return list.find((s) => s.track === this.track && s.sector === this.sector) || null;
  }

  command(v) {
    this.cmd = v; this.activity = this.m.cycles;
    const hi = v & 0xf0;
    if (hi === 0xd0) { // FORCE INTERRUPT
      this.mode = 'idle'; this.status &= ~0x03; this.typeI = true; this.busyUntil = 0; return;
    }
    if (this.mode !== 'idle') return; // occupato in un trasferimento: comando ignorato
    const disk = this.disk;
    if (!(v & 0x80)) { // ---- tipo I: restore / seek / step
      this.typeI = true; this.mode = 'idle';
      const d = this.unit >= 0 ? this.unit : 0;
      const before = this.head[d];
      if (hi === 0x00) { this.head[d] = 0; this.track = 0; }
      else if (hi === 0x10) { const delta = this.data - this.track; this.head[d] = Math.max(0, Math.min(79, this.head[d] + delta)); this.track = this.data; }
      else {
        if (hi === 0x40 || hi === 0x50) this.dir = 1; else if (hi === 0x60 || hi === 0x70) this.dir = -1;
        this.head[d] = Math.max(0, Math.min(79, this.head[d] + this.dir));
        if (v & 0x10) this.track = (this.track + this.dir) & 0xff;
      }
      // rumore: un passo per traccia attraversata, alla velocità programmata (bit r1 r0: 6/6/10/20 ms);
      // RESTORE su traccia 0 batte comunque un colpo contro il fermo
      const steps = Math.abs(this.head[d] - before), rate = [6, 6, 10, 20][v & 3];
      if (steps && this.onStep && this.drives[d]) this.onStep(steps, rate);
      // occupato per i passi + assestamento della testina (verifica) o un minimo
      this.busyUntil = this.now + this.ms(steps * rate + ((v & 0x04) ? 15 : 0)) + this.ms(0.05);
      if ((v & 0x08) && this.onHeadLoad) this.onHeadLoad();
      let st = 0x20; // testina caricata
      if ((v & 0x04) && disk) { // verifica: esiste un ID con questa traccia?
        const list = disk.tracks[this.head[d]] || [];
        if (!list.some((s) => s.track === this.track)) st |= 0x10;
      }
      this.status = st;
      return;
    }
    this.typeI = false;
    if (!disk) { this.status = 0x80; this.mode = 'idle'; return; }
    if (this.onHeadLoad) this.onHeadLoad();
    if (hi === 0x80 || hi === 0x90) { // ---- READ SECTOR
      const s = this.findSector();
      if (!s) { this.status = 0x10; this.mode = 'idle'; this.busyUntil = this.now + this.ms(400); return; } // ~2 giri
      this.cur = s; this.buf = this.sectorView(s); this.idx = 0; this.mode = 'read';
      this.firstAt = this.now + this.latencyTo(s);
      this.status = DAM_TYPE[s.dam];
      return;
    }
    if (hi === 0xa0 || hi === 0xb0) { // ---- WRITE SECTOR
      if (disk.writeProtect) { this.status = 0x40; this.mode = 'idle'; return; }
      const s = this.findSector();
      if (!s) { this.status = 0x10; this.mode = 'idle'; this.busyUntil = this.now + this.ms(400); return; }
      this.cur = s; this.buf = new Uint8Array(this.secLen(s)); this.idx = 0; this.mode = 'write';
      this.firstAt = this.now + this.latencyTo(s);
      this.status = 0x00;
      return;
    }
    if (hi === 0xc0) { // ---- READ ADDRESS
      const list = disk.tracks[this.head[this.unit]] || [];
      if (!list.length) { this.status = 0x10; this.mode = 'idle'; this.busyUntil = this.now + this.ms(400); return; }
      const s = list[this.idRot++ % list.length];
      this.firstAt = this.now + this.latency(list.indexOf(s), list.length);
      const id = [s.track, s.side, s.sector, s.n];
      const c = crc16([0xfe, ...id]);
      this.buf = Uint8Array.from([...id, c >> 8, c & 0xff]); this.idx = 0; this.mode = 'read';
      this.sector = s.track; // il FD1771 copia la traccia letta nel registro settore
      this.status = 0x00; this.cur = null;
      return;
    }
    if (hi === 0xe0) { // ---- READ TRACK (ricostruita in FM)
      const list = disk.tracks[this.head[this.unit]] || [];
      const bytes = [];
      for (let i = 0; i < 16; i++) bytes.push(0xff);
      for (const s of list) {
        for (let i = 0; i < 6; i++) bytes.push(0);
        bytes.push(0xfe, s.track, s.side, s.sector, s.n, 0xf7, 0xf7);
        for (let i = 0; i < 11; i++) bytes.push(0xff); for (let i = 0; i < 6; i++) bytes.push(0);
        bytes.push(s.dam, ...s.data, 0xf7, 0xf7); for (let i = 0; i < 12; i++) bytes.push(0xff);
      }
      while (bytes.length < 3125) bytes.push(0xff);
      this.buf = Uint8Array.from(bytes.slice(0, 3125)); this.idx = 0; this.mode = 'read'; this.status = 0x00; this.cur = null;
      this.firstAt = this.now + this.latency(0, 1); // parte dall'indice
      return;
    }
    if (hi === 0xf0) { // ---- WRITE TRACK (formattazione)
      if (disk.writeProtect) { this.status = 0x40; this.mode = 'idle'; return; }
      this.wtrack = []; this.idx = 0; this.mode = 'wtrack'; this.status = 0x00;
      this.firstAt = this.now + this.latency(0, 1); // la formattazione parte dall'impulso di indice
      return;
    }
  }

  readData() {
    this.checkSectorEnd();
    if (this.mode === 'read') {
      if (this.now < this.firstAt + this.idx * this.byteT) return this.data; // byte non ancora arrivato
      const v = this.buf[this.idx++];
      this.data = v;
      if (this.idx >= this.buf.length) this.finishRead();
      return v;
    }
    return this.data;
  }

  finishRead() {
    if (this.cur && (this.cmd & 0x10)) { // settori multipli
      this.sector = (this.sector + 1) & 0xff;
      const s = this.findSector();
      if (s) { this.cur = s; this.buf = this.sectorView(s); this.idx = 0; this.firstAt = this.now + this.latencyTo(s); this.status = DAM_TYPE[s.dam]; return; }
      this.status = (this.status & 0x60) | 0x10; this.mode = 'idle'; return;
    }
    this.mode = 'idle'; this.busyUntil = this.now + 2 * this.byteT; // CRC
  }

  writeData(v) {
    this.data = v;
    if (this.mode === 'write') {
      this.buf[this.idx++] = v;
      if (this.idx >= this.buf.length) {
        if (this.buf.length >= this.cur.data.length) this.cur.data = this.buf.slice(0, Math.max(this.cur.data.length, this.buf.length));
        else { const d = this.cur.data.slice(); d.set(this.buf); this.cur.data = d; }
        this.cur.dam = [0xfb, 0xfa, 0xf9, 0xf8][this.cmd & 3];
        this.disk.dirty = true;
        if (this.cmd & 0x10) {
          this.sector = (this.sector + 1) & 0xff;
          const s = this.findSector();
          if (s) { this.cur = s; this.buf = new Uint8Array(this.secLen(s)); this.idx = 0; this.firstAt = this.now + this.latencyTo(s); return; }
          this.status = 0x10; this.mode = 'idle'; return;
        }
        this.mode = 'idle'; this.busyUntil = this.now + 2 * this.byteT;
      }
    } else if (this.mode === 'wtrack') {
      this.wtrack.push(v); this.idx++;
      if (this.wtrack.length >= 3125) this.finishWriteTrack();
    }
  }

  // Interpreta il flusso scritto con WRITE TRACK: F7 = CRC, FE = ID, F8-FB = dati
  finishWriteTrack() {
    const w = this.wtrack, list = [];
    for (let i = 0; i < w.length; i++) {
      if (w[i] === 0xfe && i + 4 < w.length) {
        const id = { track: w[i + 1], side: w[i + 2], sector: w[i + 3], n: w[i + 4] & 3, rawN: w[i + 4] };
        let j = i + 5;
        while (j < w.length && !(w[j] >= 0xf8 && w[j] <= 0xfb)) j++;
        if (j >= w.length) break;
        // il campo dati dura fino al byte F7 (che il FD1771 sostituisce con il CRC): così valgono
        // anche i settori "non IBM" corti, come la chiave di 16 byte di SONE
        let k = j + 1;
        while (k < w.length && w[k] !== 0xf7) k++;
        if (k >= w.length) break;
        list.push({ ...id, dam: w[j], data: Uint8Array.from(w.slice(j + 1, k)) });
        i = k;
      }
    }
    const disk = this.disk;
    if (disk) { disk.tracks[this.head[this.unit]] = list; disk.dirty = true; }
    this.wtrack = null; this.status = 0x00; this.mode = 'idle'; this.busyUntil = this.now + this.byteT;
  }

  in(port) {
    switch (port) {
      case 0xd0: return this.readStatus();
      case 0xd1: return this.track;
      case 0xd2: return this.sector;
      case 0xd3: case 0xd7: return this.readData();
      default: return 0x00;
    }
  }
  out(port, v) {
    switch (port) {
      case 0xd0: this.command(v); break;
      case 0xd1: this.track = v; break;
      case 0xd2: this.sector = v; break;
      case 0xd3: case 0xd7: this.writeData(v); break;
      case 0xd6: { // selezione drive
        this.sel = -1;
        for (let i = 0; i < 4; i++) if (v & (1 << i)) { this.sel = i; break; }
        if (this.sel >= 0) { this.lastSel = this.sel; this.motorUntil = this.m.cycles + this.m.hz * 3; }
        break;
      }
    }
  }
}

if (typeof module !== 'undefined') module.exports = { FD1771, parseDisk, parseDMK, parseIMD, exportDMK, blankDisk };
