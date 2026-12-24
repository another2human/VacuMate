# VacuMate

A local browser app for controlling VacuGlide 2 and creating custom scripts.

**This project is vibecoded: developed with AI coding assistance, guided by human prompts and feedback.**

## Features

- Live motor speed with ±1 and ±5 percentage-point controls and independent valves
- Script editor with Bézier curves, valve tracks, and live level shift
- Pattern generators and funscript import
- Sequencer with repeats, pauses, and smooth transitions
- Experimental rhythm, timing, and intensity tools
- Keyboard, MIDI and gamepad bindings with guided endless knob setup
- Motor speed limits, session timer and estimated command overlay
- Local backups, script draft recovery and private sharing copies
- Recording, local libraries, JSON import/export, and linked local video
- Simulator mode for trying the app without a device

## Run the app

**Extract the standalone ZIP and open the app. No installer or terminal commands needed.**

- **Windows:** open **VacuMate.exe**.
- **Linux:** open **Start VacuMate.desktop** (allow launching if prompted).

Have **Chrome or Chromium** installed; the app opens in your browser automatically. **Node.js, Go, and Python are not required to use the standalone app.**

Start in the simulator, or choose Live mode and enter your device token.

**For developers only:** [Running from source and building packages](docs/USER_GUIDE.md#run-with-nodejs-development-alternative).

## Screenshots

### Live control

![Live control in simulator mode](docs/screenshots/live-control.png)

### Scripts

![Script editor with speed curve and valve tracks](docs/screenshots/scripts.png)

[User guide](docs/USER_GUIDE.md) · [Funscript import](docs/FUNSCRIPT_IMPORT.md) · [Device testing](docs/DEVICE_TESTING.md)

## License

VacuMate uses the [MIT License](LICENSE). See the [third-party notices](docs/THIRD_PARTY_NOTICES.txt) for bundled components.
