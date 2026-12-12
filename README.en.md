# N.E. Z80 Emulator

![My NE Z80 Emulator](web/img/banner.jpg)

[Italiano](README.md) · **English**

**▶ Try it online: <https://mynez80emulator.machacconciatori.com/>** · [the story of the project](https://mynez80emulator.machacconciatori.com/info.html) (Italian)

The **Nuova Elettronica Z80 kit computer** (early 1980s), brought back to life in the browser.

It is the web port of a DOS emulator written in 1998, rebuilt to replicate the original boards as faithfully as
possible: CPU timing, cassettes, floppy disks, video and keyboards.
The story of the project is on the [info](web/info.html) page (in Italian).

## What it emulates

| Board | Emulation |
|---|---|
| LX.382 CPU | Z80 at 1 MHz (original board), 3.86 MHz "with the modification", or 0.5 MHz |
| LX.383 / LX.384 | Hex keypad and 7-segment display, drawn on a photo of the board |
| LX.385 cassette | CDP1854 UART, Kansas City WAV files at 300/600/1200 bps with real timing and the REM motor relay, or fast loading |
| LX.387 keyboard | ASCII keyboard with the AY-5-2376 encoder, SHIFT LOCK, CTRL, BREAK |
| LX.388 video | 32×16 characters with the MC6847 on a green-phosphor monitor |
| LX.390 floppy | FD1771 with two drives, DMK and IMD images, real drive timing and sounds |
| LX.529 / LX.530 | 80×24 graphics video board with the SY6545, attributes, 320×144 graphics and beep |

Selectable EPROMs: 1K Monitor, 4K Loader, 4K Loader + Caterpillar, Basic 16K, 390, 1390 (NE-DOS),
2390 (NE-DOS G) and 683 (SONE, CP/M compatible). Two views: **Mobile** (the full console cabinet) and **Schede** (the boards).

The emulator interface is in Italian, like the original magazine and software.

## How to use it

Nothing to install: plain HTML and JavaScript, no build step and no dependencies.

- Open `web/index.html` in a browser, or serve the folder with any static web server:

  ```powershell
  python -m http.server 8765 --directory web
  ```

  then go to <http://localhost:8765>.
- To publish it, copy **all** of `web/` to your web server (for example nginx).
  After a change, bump the `?v=N` number in the `<script>` tags of `index.html` so browsers reload the files.

Disk images (DMK/IMD) and tapes (WAV) are available on [z80ne.com](https://www.z80ne.com/ita/software.asp);
load them with the drive and tape recorder buttons. Instructions for each EPROM appear under the screen.

## Structure

```
web/
  index.html    interface: CRT screen, console, keyboards, drives, tape recorder
  info.html     project story and emulated boards
  z80.js        Z80 CPU
  machine.js    memory, ports, keyboards, display, cassette, EPROM list
  disk.js       FD1771 floppy controller, DMK and IMD reading/writing
  tape.js       Kansas City WAV decoding
  video529.js   LX.529 graphics video board (SY6545)
  roms.js       EPROM images in base64 (see ROMS.en.md)
  img/          photos of the boards and chips
```

## Credits

- **Nuova Elettronica**, for the project and the magazines that described it.
- **[z80ne.com](https://www.z80ne.com/)**, for collecting and preserving documentation, ROMs and disks.
- **Marcel de Kogel**, whose Z80 core was used in the 1998 DOS emulator.
- The web port was made with the help of Claude (Anthropic).

## License

The code is released under the [MIT](LICENSE) license. The included ROMs belong to their respective authors: see [ROMS.en.md](ROMS.en.md).
