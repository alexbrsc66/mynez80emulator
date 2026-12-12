# ROM incluse

**Italiano** · [English](ROMS.en.md)

Le immagini delle EPROM sono incluse in `web/roms.js` (in base64), così l'emulatore funziona subito senza file da scaricare.
**Non sono coperte dalla licenza MIT del codice:** i diritti restano ai rispettivi autori. Sono qui solo a scopo di
conservazione storica di un computer non più in commercio da decenni.

| ROM | Chiave in `roms.js` | Indirizzo | Autore / provenienza |
|---|---|---|---|
| N.E. 1K Monitor | `cpu1k` | 8000h | Nuova Elettronica |
| 4K Loader | `cpu4k` | 8000h | Sviluppato da un amico dell'autore per caricare i programmi direttamente dall'interfaccia video (firmato «ESEN 1984») |
| 4K Loader + Caterpillar | `cater` | 8000h + 9000h | Loader come sopra; gioco **Caterpillar** © 1984 Alessandro Breschi |
| Basic 16K | `basic` | 0000h | Nuova Elettronica, dump delle EPROM della scheda dell'autore |
| EPROM 390 (floppy) | `ep390` | F000h | Nuova Elettronica, da [z80ne.com](https://www.z80ne.com/) |
| EPROM 1390 (NE-DOS) | `ep1390` | F000h | Nuova Elettronica, da z80ne.com |
| EPROM 2390 (NE-DOS G) | `ep2390` | F000h | Nuova Elettronica, da z80ne.com |
| EPROM 683 (SONE) | `ep683` | F000h | Nuova Elettronica, da z80ne.com |
| Generatori di caratteri LX.529 | `ep529`, `ep530` | — | Nuova Elettronica, da z80ne.com |

Le EPROM della scheda floppy erano montate dietro un invertitore 74LS240, quindi in giro si trovano anche
in versione complementata (`*_cpl.bin`): in `roms.js` sono già nella forma che vede la CPU.

Dischi e cassette **non** sono inclusi: le immagini (WAV, DMK, IMD) si scaricano da
[z80ne.com](https://www.z80ne.com/ita/software.asp) e si inseriscono nell'emulatore con i pulsanti dei drive e del registratore.

Se sei titolare dei diritti di una di queste ROM e preferisci che venga rimossa, apri una issue: verrà tolta.
