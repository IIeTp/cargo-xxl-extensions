"""Mirror a public Mozilla-signed XPI only when it matches the tested Firefox ZIP."""
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
import sys
from urllib.error import HTTPError
from urllib.parse import urlsplit
from urllib.request import urlopen
from zipfile import ZipFile

AMO = 'https://addons.mozilla.org/api/v5/addons/addon/cargo-xxl/'
OUTPUT = 'CargoXXL-Firefox.xpi'


def validate(original, data, digest):
    if digest != 'sha256:' + sha256(data).hexdigest():
        raise ValueError('XPI checksum does not match Mozilla')
    with ZipFile(original) as source, ZipFile(BytesIO(data)) as xpi:
        entries = [f.filename for f in xpi.infolist() if not f.is_dir()]
        signatures = {'META-INF/mozilla.rsa', 'META-INF/mozilla.sf', 'META-INF/manifest.mf'}
        if not signatures.issubset(entries) or len(set(entries)) != len(entries):
            raise ValueError('Missing signature files or duplicate entries')
        if {n for n in entries if not n.startswith('META-INF/')} != set(source.namelist()):
            raise ValueError('Unexpected files in the signed extension')
        for name in source.namelist():
            left, right = source.read(name), xpi.read(name)
            if name == 'manifest.json':
                left, right = json.loads(left), json.loads(right)
            if left != right:
                raise ValueError(f'Signed payload differs from GitHub release in {name}')


def mirror(original):
    with ZipFile(original) as source:
        manifest = json.loads(source.read('manifest.json'))
    try:
        with urlopen(AMO, timeout=30) as response:
            addon = json.load(response)
    except HTTPError as exc:
        if exc.code not in (401, 403, 404):
            raise
        print('No public Mozilla listing available yet')
        return
    if addon['guid'] != manifest['browser_specific_settings']['gecko']['id']:
        raise ValueError('Mozilla add-on identity mismatch')
    version = addon.get('current_version') or {}
    if version.get('version') != manifest['version']:
        print('Waiting for the matching public Mozilla version')
        return
    item = version['file']
    url = urlsplit(item['url'])
    if url.scheme != 'https' or url.hostname != 'addons.mozilla.org':
        raise ValueError('Unexpected Mozilla download URL')
    with urlopen(item['url'], timeout=45) as response:
        data = response.read(8 * 1024 * 1024)
    validate(original, data, item['hash'])
    Path(OUTPUT).write_bytes(data)
    print('Mozilla release matched', manifest['version'], item['hash'])


if __name__ == '__main__':
    mirror(Path(sys.argv[1]))
