# Included ROMs

[Italiano](ROMS.md) · **English**

The EPROM images are embedded in `web/roms.js` (base64), so the emulator works right away with nothing to download.
**They are not covered by the MIT license of the code:** the rights remain with their respective authors. They are
included only to preserve a computer that has been off the market for decades.

| ROM | Key in `roms.js` | Address | Author / source |
|---|---|---|---|
| N.E. 1K Monitor | `cpu1k` | 8000h | Nuova Elettronica |
| 4K Loader | `cpu4k` | 8000h | Written by a friend of the author to load programs directly from the video interface (signed "ESEN 1984") |
| 4K Loader + Caterpillar | `cater` | 8000h + 9000h | Loader as above; **Caterpillar** game © 1984 Alessandro Breschi |
| Basic 16K | `basic` | 0000h | Nuova Elettronica, dumped from the EPROMs on the author's board |
| EPROM 390 (floppy) | `ep390` | F000h | Nuova Elettronica, from [z80ne.com](https://www.z80ne.com/) |
| EPROM 1390 (NE-DOS) | `ep1390` | F000h | Nuova Elettronica, from z80ne.com |
| EPROM 2390 (NE-DOS G) | `ep2390` | F000h | Nuova Elettronica, from z80ne.com |
| EPROM 683 (SONE) | `ep683` | F000h | Nuova Elettronica, from z80ne.com |
| LX.529 character generators | `ep529`, `ep530` | — | Nuova Elettronica, from z80ne.com |

The floppy board EPROMs sat behind a 74LS240 inverter, so they are also found in complemented form
(`*_cpl.bin`): in `roms.js` they are already in the form the CPU sees.

Disks and tapes are **not** included: download the images (WAV, DMK, IMD) from
[z80ne.com](https://www.z80ne.com/ita/software.asp) and load them with the drive and tape recorder buttons.

If you hold the rights to one of these ROMs and would like it removed, please open an issue and it will be taken down.
