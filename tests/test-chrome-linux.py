"""Exercise Chrome's native packer on an isolated runner using disposable keys."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
from xml.etree import ElementTree as ET
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'extension'))
import chrome_linux as linux


def check_package(source, key, target, version, app_id):
    linux.package(source, key, target, 'v' + version, app_id)
    crx = target / linux.PACKAGE
    files = linux.contents(crx)
    embedded = json.loads(files['manifest.json'])
    assert embedded.pop('update_url') == linux.UPDATES
    assert embedded == json.loads(linux.contents(source)['manifest.json'])
    assert not any(name.endswith(('.pem', '.key')) for name in files)
    update = ET.parse(target / 'updates.xml').getroot()
    assert update.tag == '{' + linux.NAMESPACE + '}gupdate'
    assert update.get('protocol') == '2.0'
    app = update.find('{*}app')
    assert app.get('appid') == app_id
    release = app.find('{*}updatecheck')
    assert release.get('version') == version
    assert release.get('codebase') == linux.RELEASES + '/download/v' + version + '/' + crx.name
    assert release.get('hash_sha256') == hashlib.sha256(crx.read_bytes()).hexdigest()
    assert int(release.get('size')) == crx.stat().st_size


with TemporaryDirectory() as folder:
    tmp = Path(folder)
    key = tmp / 'test.pem'
    subprocess.run(['openssl', 'genrsa', '-out', key, '2048'], check=True)
    app_id = linux.extension_id(key)
    source = ROOT / 'build/extensions/CargoXXL-Chromium.zip'
    original = linux.contents(source)
    manifest = json.loads(original['manifest.json'])
    current = manifest['version']
    check_package(source, key, tmp / 'current', current, app_id)
    new_version = str(int(current.split('.')[0]) + 1) + '.0.0'
    manifest['version'] = new_version
    with ZipFile(tmp / 'new.zip', 'w') as archive:
        for name, content in original.items():
            archive.writestr(name, json.dumps(manifest) if name == 'manifest.json' else content)
    check_package(tmp / 'new.zip', key, tmp / 'next', new_version, app_id)
    other = tmp / 'other.pem'
    subprocess.run(['openssl', 'genrsa', '-out', other, '2048'], check=True)
    for tag, identity in [('v' + new_version, app_id), ('v' + current, linux.extension_id(other))]:
        try:
            linux.package(source, key, tmp / 'bad', tag, identity)
        except ValueError:
            continue
        raise AssertionError('Mismatched identity or tag accepted')
    assert linux.contents(source) == original
    assert 'update_url' not in json.loads(linux.contents(ROOT / 'build/extensions/CargoXXL-Firefox.zip')['manifest.json'])
    print('PASS native CRX3 packaging, stable ID across versions, release URLs, hash, wrong key and tag rejection')
