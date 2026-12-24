#!/usr/bin/env python3
"""Build release ZIPs, an unpacked Linux build and stable local launchers."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parent.parent
LICENSE = (ROOT / 'LICENSE').read_bytes()
NOTICES = (ROOT / 'docs' / 'THIRD_PARTY_NOTICES.txt').read_bytes()
VERSION = json.loads((ROOT / 'package.json').read_text())['version']
DIST = ROOT / 'dist'
GUIDE = """VacuMate — standalone edition

No Node.js installation or terminal commands are required.
Install Chrome or Chromium if you do not already have it.

WINDOWS: Extract the entire ZIP, then double-click VacuMate.exe.
LINUX: Extract the entire ZIP, then open Start VacuMate.desktop.
Your file manager may ask you to allow/trust the launcher or enable execution
in its file Properties. You can also launch the VacuMate executable directly.

The launcher opens http://localhost:4174 in Chrome/Chromium. If it does not
open automatically, open that address in Chrome/Chromium yourself.
Closing the last VacuMate tab quits the launcher after about 5 seconds and
a bounded device cleanup attempt. Closing the controlling tab requests motor
stop and opens both valves, even if another tab remains. Refresh reconnects
within the grace but playback waits for your manual restart. Background tabs
and minimized windows keep the app running. Open a UI within 60 seconds of
launch or the launcher exits. Ctrl+C also performs device cleanup before exit.
The app starts in simulator mode. Enter your own device token to connect.
Use Live for direct controls and recording. Use Scripts for the editor and
its expandable Library. Generator opens a separate preview workspace; use
Open in editor to transfer your chosen result. Settings contains input mappings
and Diagnostics. Sequencer arranges saved script copies into longer sessions
with repeats, pauses, optional transitions, and a global playback level offset.
Internet access is needed for the vendor device API, not to load the app.

Your patterns and settings stay in this browser on this computer.
Use the same browser/profile and http://localhost:4174 on every launch.
Libraries from the development address (port 4173) are separate: export there
and import here. Keep exported backups when updating or switching computers.

To update: stop playback, quit the old launcher, extract the new release,
and start it. Browser libraries remain available at the same address.
Opening the same version again reopens its existing instance.
If an older launcher is running, stop playback and quit it before starting
the new version. The launcher will tell you when a different version is open.

This launcher serves embedded app files and relays authenticated device
commands only on this computer. It retains connection details in memory for
cleanup; they are not added to source or exports. Use only one server per
physical device. Device/network failure can prevent confirmed stop or valve
release; shutdown attempts are bounded. Browser timing is unchanged. Keep the computer
awake and the browser open during playback.

Linux is tested locally. Windows packages are cross-built and need a test
on Windows before wider distribution. Desktop/browser and live device
behavior still need verification on each supported system.
"""
def desktop_quote(argument):
    for char in ("\\", '"', "$", "`"):
        argument = argument.replace(char, "\\" + char)
    return '"' + argument.replace("\\", "\\\\") + '"'


DESKTOP = """[Desktop Entry]
Type=Application
Name=VacuMate
Comment=Start VacuMate in Chrome or Chromium
Exec=sh -c {command} sh %k
Terminal=true
Categories=Utility;
""".replace("{command}", desktop_quote('cd "$(dirname "$1")" && exec ./VacuMate'))


RUN_LATEST = b"""#!/bin/sh
# Updated automatically by scripts/build-launcher.py.
set -eu
base_dir=$(CDPATH= cd -P "$(dirname "$0")" && pwd)
if [ ! -x "$base_dir/latest-linux/VacuMate" ]; then
    echo "No unpacked Linux build found. Run scripts/build-launcher.py first." >&2
    exit 1
fi
cd "$base_dir/latest-linux"
exec ./VacuMate "$@"
"""
LATEST_DESKTOP = DESKTOP.replace('Name=VacuMate\n', 'Name=VacuMate — Run latest\n').replace(
    desktop_quote('cd "$(dirname "$1")" && exec ./VacuMate'),
    desktop_quote('cd "$(dirname "$1")" && exec ./run-latest.sh'))


def atomic_file(path, data, executable=False):
    # Stage beside the destination so replacement works across filesystem mounts.
    with tempfile.TemporaryDirectory(prefix='.vacumate-write-', dir=path.parent) as tmp:
        staged = Path(tmp) / path.name
        staged.write_bytes(data)
        staged.chmod(0o755 if executable else 0o644)
        os.replace(staged, path)


def publish_linux(binary, version=VERSION, dist=DIST):
    folder = dist / f'VacuMate-{version}-linux-x64'
    latest = dist / 'latest-linux'
    if folder.is_symlink() or (folder.exists() and not folder.is_dir()):
        raise ValueError(f'Unpacked build destination is not a regular directory: {folder}')
    if latest.exists() and not latest.is_symlink():
        raise ValueError(f'Refusing to overwrite an existing non-link: {latest}')
    folder.mkdir(exist_ok=True)
    atomic_file(folder / 'VacuMate', binary, True)
    atomic_file(folder / 'START HERE.txt', GUIDE.encode())
    atomic_file(folder / 'LICENSE', LICENSE)
    atomic_file(folder / 'THIRD PARTY NOTICES.txt', NOTICES)
    atomic_file(folder / 'Start VacuMate.desktop', DESKTOP.encode(), True)
    atomic_file(dist / 'run-latest.sh', RUN_LATEST, True)
    atomic_file(dist / 'Run latest.desktop', LATEST_DESKTOP.encode(), True)
    # Publish only after all three exports and the unpacked executable succeeded.
    with tempfile.TemporaryDirectory(prefix='.vacumate-link-', dir=dist) as tmp:
        staged_link = Path(tmp) / 'latest-linux'
        staged_link.symlink_to(folder.name, target_is_directory=True)
        os.replace(staged_link, latest)
    print(f'{folder} (ready to run)', flush=True)
    print(f'{dist / "Run latest.desktop"} (latest: {version})', flush=True)


def archive_file(archive, name, data, executable=False):
    info = zipfile.ZipInfo(name)
    info.create_system = 3
    info.external_attr = (0o100755 if executable else 0o100644) << 16
    info.compress_type = zipfile.ZIP_DEFLATED
    archive.writestr(info, data)


def main():
    DIST.mkdir(exist_ok=True)
    checksums = []
    linux_binary = None
    with tempfile.TemporaryDirectory(prefix='vacumate-build-') as tmp:
        env = dict(os.environ, CGO_ENABLED='0', GOTOOLCHAIN='local',
                   GOCACHE=str(Path(tempfile.gettempdir()) / 'vacumate-go-cache'))
        subprocess.run(['go', 'test', './...'], cwd=ROOT, env=env, check=True)
        for system in ('linux', 'windows'):
            binary_name = 'VacuMate.exe' if system == 'windows' else 'VacuMate'
            binary = Path(tmp) / binary_name
            subprocess.run(['go', 'build', '-trimpath', '-buildvcs=false', '-ldflags=-s -w',
                            '-o', str(binary), '.'], cwd=ROOT,
                           env=dict(env, GOOS=system, GOARCH='amd64'), check=True)
            if system == 'linux':
                linux_binary = binary.read_bytes()
            stem = f'VacuMate-{VERSION}-{system}-x64'
            target = DIST / f'{stem}.zip'
            with zipfile.ZipFile(target, 'w') as archive:
                archive_file(archive, f'{stem}/{binary_name}', binary.read_bytes(), True)
                archive_file(archive, f'{stem}/START HERE.txt', GUIDE.encode())
                archive_file(archive, f'{stem}/LICENSE', LICENSE)
                archive_file(archive, f'{stem}/THIRD PARTY NOTICES.txt', NOTICES)
                if system == 'linux':
                    archive_file(archive, f'{stem}/Start VacuMate.desktop', DESKTOP.encode(), True)
            checksums.append(f'{hashlib.sha256(target.read_bytes()).hexdigest()}  {target.name}')
            print(f'{target} ({target.stat().st_size / 1024 / 1024:.1f} MB)', flush=True)
    (DIST / 'SHA256SUMS.txt').write_text('\n'.join(checksums) + '\n')
    subprocess.run([sys.executable, str(ROOT / 'scripts/package-source.py')], cwd=ROOT, check=True)
    publish_linux(linux_binary)


if __name__ == '__main__':
    main()
