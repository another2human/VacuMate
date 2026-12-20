# VacuMate

A local browser app for controlling VacuGlide 2 and creating custom scripts.

## Features

- Live motor speed and independent valve controls
- Script editor with Bézier curves, valve tracks, and live level shift
- Pattern generators and funscript import
- Sequencer with repeats, pauses, and smooth transitions
- Experimental rhythm, timing, and intensity tools
- Keyboard, MIDI, and gamepad bindings
- Recording, local libraries, JSON import/export, and linked local video
- Simulator mode for trying the app without a device

## Run

Install **Node.js 20.11+** and **Chrome/Chromium**, then:

```sh
git clone https://github.com/another2human/VacuMate.git
cd VacuMate
npm ci
npm start
```

Open **http://localhost:4173**. Start in the simulator, or choose Live mode and enter your device token.

**Portable builds:** with Go 1.23+ and Python 3 installed, run `python3 scripts/build-launcher.py`. Extract a ZIP from `dist/` and open **VacuMate.exe** (Windows) or **Start VacuMate.desktop** (Linux).

## Screenshots

### Live control

![Live control in simulator mode](docs/screenshots/live-control.png)

### Scripts

![Script editor with speed curve and valve tracks](docs/screenshots/scripts.png)

[User guide](docs/USER_GUIDE.md) · [Funscript import](docs/FUNSCRIPT_IMPORT.md) · [Device testing](docs/DEVICE_TESTING.md)
