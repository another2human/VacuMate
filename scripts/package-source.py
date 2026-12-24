#!/usr/bin/env python3
"""Create a source-only ZIP without repository history or internal notes."""
import hashlib
import json
from pathlib import Path
import zipfile

ROOT = Path(__file__).resolve().parent.parent


def package_source():
    version = json.loads((ROOT / 'package.json').read_text())['version']
    prefix = f'VacuMate-{version}-source'
    destination = ROOT / 'dist' / f'{prefix}.zip'
    destination.parent.mkdir(exist_ok=True)
    # Explicit roots and extensions prevent accidental inclusion of credentials,
    # browser data, Git history, caches, personal exports, and planning documents.
    files = [ROOT / name for name in (
        'LICENSE', '.github/workflows/verify.yml', 'README.md', 'index.html', 'styles.css', 'package.json', 'server.mjs',
        'go.mod', 'go.sum', 'launcher.go', 'launcher_test.go', 'lifecycle.go', 'lifecycle_test.go', 'package-lock.json', '.gitignore', 'docs/SHUTDOWN.md',
        'docs/DEVICE_TESTING.md', 'docs/FUNSCRIPT_IMPORT.md', 'docs/THIRD_PARTY_NOTICES.txt',
        'docs/USER_GUIDE.md', 'docs/screenshots/live-control.png', 'docs/screenshots/scripts.png',
    )]
    for folder, pattern in (('backend', '*.mjs'), ('tests/fixtures', '*.mjs'), ('src', '*.js'), ('tests', '*.test.js'), ('scripts', '*.mjs'), ('scripts', '*.py')):
        files.extend(sorted((ROOT / folder).glob(pattern)))
    with zipfile.ZipFile(destination, 'w') as archive:
        for file in files:
            if file.is_symlink():
                raise ValueError(f'Source packaging does not follow symlinks: {file.name}')
            entry = zipfile.ZipInfo(f'{prefix}/{file.relative_to(ROOT).as_posix()}')
            entry.create_system = 3
            entry.external_attr = 0o100644 << 16
            entry.compress_type = zipfile.ZIP_DEFLATED
            archive.writestr(entry, file.read_bytes())
    checksum = hashlib.sha256(destination.read_bytes()).hexdigest()
    (destination.parent / f'{prefix}.sha256').write_text(f'{checksum}  {destination.name}\n')
    print(f'{destination} ({len(files)} source files)', flush=True)
    return destination


if __name__ == '__main__':
    package_source()
