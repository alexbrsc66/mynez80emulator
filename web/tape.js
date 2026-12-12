// Cassetta LX.385: decodifica WAV "Kansas City" (CDP1854) -> byte del nastro.
// 0 = 1200 Hz, 1 = 2400 Hz a 300 bps (frequenze raddoppiate a 600/1200 bps).
// Byte: 1 start (0), 8 dati LSB first, 1 parità (pari), 2 stop (1).
'use strict';

// Legge un WAV PCM (8/16/24/32 bit, mono o stereo) -> {rate, samples: Float32Array}
function parseWav(buf) {
  const dv = new DataView(buf);
  const tag = (o) => String.fromCharCode(dv.getUint8(o), dv.getUint8(o + 1), dv.getUint8(o + 2), dv.getUint8(o + 3));
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') return null;
  let p = 12, fmt = null, data = null;
  while (p + 8 <= dv.byteLength) {
    const id = tag(p), len = dv.getUint32(p + 4, true);
    if (id === 'fmt ') fmt = { format: dv.getUint16(p + 8, true), ch: dv.getUint16(p + 10, true), rate: dv.getUint32(p + 12, true), bits: dv.getUint16(p + 22, true) };
    if (id === 'data') { data = { off: p + 8, len: Math.min(len, dv.byteLength - p - 8) }; break; }
    p += 8 + len + (len & 1);
  }
  if (!fmt || !data || (fmt.format !== 1 && fmt.format !== 3 && fmt.format !== 0xfffe)) return null;
  const bps = fmt.bits >> 3, frame = bps * fmt.ch, n = Math.floor(data.len / frame);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const o = data.off + i * frame; // primo canale
    let v;
    if (fmt.format === 3) v = dv.getFloat32(o, true);
    else if (bps === 1) v = (dv.getUint8(o) - 128) / 128;
    else if (bps === 2) v = dv.getInt16(o, true) / 32768;
    else if (bps === 3) v = ((dv.getUint8(o) | (dv.getUint8(o + 1) << 8) | (dv.getInt8(o + 2) << 16))) / 8388608;
    else v = dv.getInt32(o, true) / 2147483648;
    out[i] = v;
  }
  return { rate: fmt.rate, samples: out };
}

// Segnale -> livelli di tono per campione (1 = 2400 Hz / silenzio, 0 = 1200 Hz)
function toneTrack(x, rate, baud) {
  const n = x.length;
  // togli la componente continua (media mobile) e calcola l'ampiezza
  const W = Math.max(8, Math.round(rate / 1200));
  const y = new Float32Array(n);
  let acc = 0, peak = 0;
  for (let i = 0; i < n; i++) {
    acc += x[i]; if (i >= W) acc -= x[i - W];
    y[i] = x[i] - acc / Math.min(i + 1, W);
    const a = Math.abs(y[i]); if (a > peak) peak = a;
  }
  const hyst = Math.max(peak * 0.08, 1e-4);
  const f1 = 2400 * baud / 300, t1 = rate / (2 * f1), thr = t1 * 1.5;
  const tone = new Uint8Array(n).fill(1);
  let state = y[0] > 0 ? 1 : 0, last = 0;
  for (let i = 0; i < n; i++) {
    const v = y[i];
    if ((state === 0 && v > hyst) || (state === 1 && v < -hyst)) {
      const len = i - last;
      const val = len < thr ? 1 : (len > t1 * 6 ? 1 : 0);
      if (!val) tone.fill(0, last, i);
      last = i; state ^= 1;
    }
  }
  return tone;
}

// Livelli -> byte UART
function uartDecode(tone, rate, baud) {
  const n = tone.length, bl = rate / baud;
  const bytes = [], times = [];
  let errors = 0, i = 0;
  while (i < n - bl * 11.5) {
    if (tone[i] !== 0) { i++; continue; }
    const c = i + bl / 2;
    if (tone[Math.floor(c)] !== 0) { i++; continue; }
    let data = 0;
    for (let k = 0; k < 8; k++) data |= tone[Math.floor(c + bl * (k + 1))] << k;
    const par = tone[Math.floor(c + bl * 9)];
    const s1 = tone[Math.floor(c + bl * 10)], s2 = tone[Math.floor(c + bl * 11)];
    let ones = 0; for (let k = 0; k < 8; k++) ones += (data >> k) & 1;
    if (par !== (ones & 1) || !s1 || !s2) errors++;
    bytes.push(data);
    times.push((i + bl * 11) / rate); // istante (s) in cui il byte è completo, cioè pronto nella UART
    i = Math.floor(i + bl * 10.5); // riparti a metà del primo stop
  }
  return { bytes: Uint8Array.from(bytes), errors, times: Float64Array.from(times) };
}

// Prova 300/600/1200 bps e tiene il risultato migliore
function decodeTape(rate, samples) {
  let best = null;
  for (const baud of [300, 600, 1200]) {
    if (rate / (2 * (2400 * baud / 300)) < 2.2) continue; // frequenza di campionamento troppo bassa
    const r = uartDecode(toneTrack(samples, rate, baud), rate, baud);
    const score = r.bytes.length - r.errors * 4;
    if (r.bytes.length && (!best || score > best.score)) best = { baud, score, bytes: r.bytes, errors: r.errors, times: r.times };
  }
  return best;
}

// Nastro sintetico per i file .bin: Kansas City a 300 bps (0 = 1200 Hz, 1 = 2400 Hz), 1 s di tono d'avvio.
// Restituisce i campioni audio e l'istante in cui ogni byte è pronto.
function synthTape(bytes, rate = 22050, baud = 300) {
  const bitLen = rate / baud, lead = Math.round(rate * 1.0);
  const total = lead + Math.ceil(bytes.length * 12 * bitLen) + Math.round(rate * 0.3); // 12 bit: start, 8 dati, parità, 2 stop
  const out = new Float32Array(total), times = new Float64Array(bytes.length);
  let ph = 0, pos = 0;
  const tone = (f, n) => { for (let k = 0; k < n && pos < total; k++) { ph += 2 * Math.PI * f / rate; out[pos++] = Math.sin(ph) > 0 ? 0.5 : -0.5; } };
  tone(2400, lead);
  for (let b = 0; b < bytes.length; b++) {
    const v = bytes[b];
    let ones = 0; for (let k = 0; k < 8; k++) ones += (v >> k) & 1;
    const bits = [0]; for (let k = 0; k < 8; k++) bits.push((v >> k) & 1); bits.push(ones & 1, 1, 1);
    const start = pos;
    bits.forEach((bt, k) => tone(bt ? 2400 * baud / 300 : 1200 * baud / 300, Math.round(start + (k + 1) * bitLen) - pos));
    times[b] = pos / rate;
  }
  tone(2400, total - pos);
  return { samples: out, rate, times };
}

if (typeof module !== 'undefined') module.exports = { parseWav, decodeTape, synthTape };
