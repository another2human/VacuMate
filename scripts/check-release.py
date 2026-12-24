#!/usr/bin/env python3
"""Verify exports and exercise Run latest without starting a device session."""
import hashlib
import json
from pathlib import Path
import subprocess
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / 'dist'
VERSION = json.loads((ROOT / 'package.json').read_text())['version']
folder = DIST / f'VacuMate-{VERSION}-linux-x64'
assert (DIST / 'latest-linux').is_symlink()
assert (DIST / 'latest-linux').resolve() == folder.resolve()
for kind in ['linux-x64', 'windows-x64', 'source']:
    path = DIST / f'VacuMate-{VERSION}-{kind}.zip'
    with zipfile.ZipFile(path) as archive:
        assert archive.testzip() is None
        assert archive.read(f'{path.stem}/LICENSE') == (ROOT / 'LICENSE').read_bytes()
        notice = 'docs/THIRD_PARTY_NOTICES.txt' if kind == 'source' else 'THIRD PARTY NOTICES.txt'
        assert archive.read(f'{path.stem}/{notice}') == (ROOT / 'docs/THIRD_PARTY_NOTICES.txt').read_bytes()
        for name in archive.namelist():
            data = archive.read(name)
            if kind == 'source' and not name.endswith('/'):
                relative = Path(*Path(name).parts[1:])
                assert data == (ROOT / relative).read_bytes(), relative
            if kind == 'linux-x64' and not name.endswith('/'):
                relative = Path(*Path(name).parts[1:])
                assert data == (folder / relative).read_bytes(), relative
    print(f'{path.name}: integrity and contents verified')
for name in ['VacuMate', 'Start VacuMate.desktop']:
    assert (folder / name).stat().st_mode & 0o111, name
for name in ['run-latest.sh', 'Run latest.desktop']:
    assert (DIST / name).stat().st_mode & 0o111, name
for line in (DIST / 'SHA256SUMS.txt').read_text().splitlines():
    checksum, name = line.split()
    assert hashlib.sha256((DIST / name).read_bytes()).hexdigest() == checksum, name
source = DIST / f'VacuMate-{VERSION}-source.zip'
assert hashlib.sha256(source.read_bytes()).hexdigest() == source.with_suffix('.sha256').read_text().split()[0]

# Use a fake executable to verify path handling and argument forwarding. The
# real launcher is never run, so an existing app/device session is untouched.
with tempfile.TemporaryDirectory(prefix='vacumate-launch-check-') as tmp:
    base = Path(tmp) / 'dist with spaces'
    base.mkdir()
    script = base / 'run-latest.sh'
    script.write_bytes((DIST / 'run-latest.sh').read_bytes())
    missing = subprocess.run(['sh', str(script)], cwd=tmp, capture_output=True, text=True)
    assert missing.returncode != 0 and 'No unpacked Linux build' in missing.stderr
    target = base / 'latest-linux'
    target.mkdir()
    fake = target / 'VacuMate'
    fake.write_text('#!/bin/sh\npwd -P\nprintf "%s\\n" "$@"\n')
    fake.chmod(0o755)
    result = subprocess.run(['sh', str(script), '-no-browser', 'argument with spaces'], cwd=tmp, capture_output=True, text=True)
    assert result.returncode == 0, result.stderr
    assert result.stdout.splitlines() == [str(target.resolve()), '-no-browser', 'argument with spaces']
print('Run latest: executable permissions, spaces, working directory, arguments and missing-build behavior verified')
