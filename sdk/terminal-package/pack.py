"""Wrap the same Windows x64 binary shipped by a first-party Harness Terminal tool."""
import hashlib
import json
import re
import sys
import zipfile
from pathlib import Path

assets = Path(__file__).resolve().parent


def build(src, dist):
    manifest = json.loads((src / 'plugin.json').read_text(encoding='utf-8'))
    name = manifest['id']
    if not (re.fullmatch(r'[a-z][a-z0-9-]{1,55}', name)
            and re.fullmatch(r'\d+\.\d+\.\d+', manifest['version'])
            and manifest['repository'] == 'hongmengchen/' + name
            and manifest['runtime'] == 'tui' and manifest['schema'] == 1
            and manifest['engines']['harnessTerminal'] == 1
            and 'windows/amd64' in manifest['platforms']):
        raise ValueError('Unsupported terminal manifest')
    binary = (dist / (name + '_windows_amd64.exe')).read_bytes()
    if not binary.startswith(b'MZ'):
        raise ValueError('Expected a Windows executable')
    meta = manifest['desk']
    if not re.fullmatch(r'#[0-9a-f]{6}', meta['color']) or not re.fullmatch('[A-Z]', meta['letter']):
        raise ValueError('Invalid icon')
    icon = (assets / 'icon.svg').read_text(encoding='utf-8').replace('COLOR', meta['color']).replace('LETTER', meta['letter'])
    bundle = {key: manifest[key] for key in ('id', 'version', 'name', 'description', 'repository')}
    bundle.update(protocol=1, engines={'harnessDesk': '^1.2.1'}, platforms=['win32-x64'],
                  ui='index.html', icon='icon.svg', backend='backend.cjs',
                  methods=['verify'], permissions=['terminal', 'filesystem'],
                  entries={mode: {'runtime': 'node', 'file': 'cli.cjs', 'args': [mode]} for mode in ('tui', 'cli')},
                  contributes={'label': meta['label'], 'commands': ['tui', 'help']},
                  native={'file': name + '.exe', 'sha256': hashlib.sha256(binary).hexdigest()})
    files = {'plugin.json': json.dumps(bundle, indent=2, ensure_ascii=False).encode(),
             'guide.json': json.dumps(meta, ensure_ascii=False).encode(),
             'icon.svg': icon.encode(), name + '.exe': binary, 'LICENSE': (src / 'LICENSE').read_bytes()}
    for file in ('cli.cjs', 'backend.cjs', 'index.html', 'guide.js', 'style.css'):
        files[file] = (assets / file).read_text(encoding='utf-8').encode()
    path = dist / (name + '-plugin.zip')
    with zipfile.ZipFile(path, 'w') as archive:
        for file, data in sorted(files.items()):
            archive.writestr(zipfile.ZipInfo(file), data, compress_type=zipfile.ZIP_DEFLATED)
    print(path.name, hashlib.sha256(path.read_bytes()).hexdigest())


if __name__ == '__main__':
    build(Path(sys.argv[1]), Path(sys.argv[2]))
