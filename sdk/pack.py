"""Build a deterministic, script-free Desk web plugin archive from a directory."""
import hashlib
import json
from pathlib import Path
import sys
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

root = Path(sys.argv[1])
manifest = json.loads((root / 'plugin.json').read_text(encoding='utf8'))
if manifest.get('type') != 'web' or 'backend' in manifest or manifest['ui'] != 'index.html':
    raise SystemExit('Expected web manifest with index.html and no backend')
out = root / 'plugin.zip'
with ZipFile(out, 'w') as archive:
    for name in ['plugin.json', 'index.html']:
        archive.writestr(ZipInfo(name), (root / name).read_bytes(), ZIP_DEFLATED)
print(manifest['id'], manifest['version'], hashlib.sha256(out.read_bytes()).hexdigest())
