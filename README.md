# N.E. Z80 Emulator

![My NE Z80 Emulator](web/img/banner.jpg)

**Italiano** · [English](README.en.md)

**▶ Provalo online: <https://mynez80emulator.machacconciatori.com/>** · [la storia del progetto](https://mynez80emulator.machacconciatori.com/info.html)

Il computer **Z80 in scatola di montaggio di Nuova Elettronica** (primi anni '80), rimesso in funzione nel browser.

È il porting web di un emulatore per DOS scritto nel 1998, ricostruito per replicare il più fedelmente possibile
l'hardware delle schede originali: tempi della CPU, cassette, floppy, video e tastiere.
La storia del progetto è nella pagina [info](web/info.html).

## Cosa emula

| Scheda | Emulazione |
|---|---|
| LX.382 CPU | Z80 a 1 MHz (scheda originale), 3,86 MHz "con la modifica" o 0,5 MHz |
| LX.383 / LX.384 | Tastiera esadecimale e display a 7 segmenti, con la foto della scheda |
| LX.385 cassette | UART CDP1854, file WAV Kansas City 300/600/1200 bps con tempi reali e relè REM, oppure caricamento veloce |
| LX.387 tastiera | Tastiera ASCII con encoder AY-5-2376, SHIFT LOCK, CTRL, BREAK |
| LX.388 video | 32×16 caratteri con MC6847 su monitor a fosfori verdi |
| LX.390 floppy | FD1771 con due drive, immagini DMK e IMD, tempi e rumori del drive |
| LX.529 / LX.530 | Video grafica 80×24 con SY6545, attributi, grafica 320×144 e beep |

EPROM selezionabili: Monitor 1K, 4K Loader, 4K Loader + Caterpillar, Basic 16K, 390, 1390 (NE-DOS),
2390 (NE-DOS G) e 683 (SONE, compatibile CP/M). Due viste: **Mobile** (la consolle completa) e **Schede**.

## Come si usa

Non serve installare nulla: è HTML e JavaScript puro, senza build e senza dipendenze.

- Apri `web/index.html` nel browser, oppure servi la cartella con un server statico:

  ```powershell
  python -m http.server 8765 --directory web
  ```

  e vai su <http://localhost:8765>.
- Per pubblicarlo basta copiare **tutto** il contenuto di `web/` sul server web (per esempio nginx).
  Dopo una modifica aumenta il numero `?v=N` nei tag `<script>` di `index.html`, così i browser ricaricano i file.

Dischi (DMK/IMD) e cassette (WAV) si trovano su [z80ne.com](https://www.z80ne.com/ita/software.asp)
e si inseriscono con i pulsanti dei drive e del registratore. Le istruzioni per ogni EPROM compaiono sotto lo schermo.

## Struttura

```
web/
  index.html    interfaccia: schermo CRT, consolle, tastiere, drive, registratore
  info.html     storia del progetto e schede emulate
  z80.js        CPU Z80
  machine.js    memoria, porte, tastiere, display, cassetta, elenco delle EPROM
  disk.js       controller floppy FD1771 e lettura/scrittura DMK e IMD
  tape.js       decodifica dei WAV Kansas City
  video529.js   scheda video grafica LX.529 (SY6545)
  roms.js       immagini delle EPROM in base64 (vedi ROMS.md)
  img/          foto delle schede e dei chip
```

## Crediti

- **Nuova Elettronica**, per il progetto e le riviste che lo descrivevano.
- **[z80ne.com](https://www.z80ne.com/)**, per aver raccolto e conservato documentazione, ROM e dischi.
- **Marcel de Kogel**, il cui core Z80 era usato nell'emulatore DOS del 1998.
- Il porting web è stato realizzato con l'aiuto di Claude (Anthropic).

## Licenza

Il codice è distribuito con licenza [MIT](LICENSE). Le ROM incluse restano dei rispettivi autori: vedi [ROMS.md](ROMS.md).
