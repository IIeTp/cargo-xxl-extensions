"""Test payload and integrity checks offline. No Mozilla credentials or publishing."""
from hashlib import sha256
from io import BytesIO
from pathlib import Path
import sys
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'extension'))
import firefox_release as release

original = ROOT / 'build/extensions/CargoXXL-Firefox.zip'


def fixture(changed=False, signed=True):
    blob = BytesIO(original.read_bytes())
    with ZipFile(blob, 'a') as z:
        if signed:
            for name in ['mozilla.rsa', 'mozilla.sf', 'manifest.mf']:
                z.writestr('META-INF/' + name, b'fixture')
        if changed:
            z.writestr('unexpected.js', b'')
    data = blob.getvalue()
    return data, 'sha256:' + sha256(data).hexdigest()


data, digest = fixture()
release.validate(original, data, digest)
for case in [fixture(changed=True), fixture(signed=False), (data, 'sha256:wrong')]:
    try:
        release.validate(original, *case)
    except ValueError:
        continue
    raise AssertionError('Mismatched or unsigned package accepted')
print('PASS Firefox mirror accepts matching payload and rejects missing signature files, modified files and wrong hash')
