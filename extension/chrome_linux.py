"""Pack the tested Chromium ZIP into a separately signed, self-updating Linux CRX."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import shutil
import subprocess
from tempfile import TemporaryDirectory
from xml.etree import ElementTree as ET
from zipfile import ZipFile

RELEASES = 'https://github.com/IIeTp/cargo-xxl-extensions/releases'
UPDATES = RELEASES + '/latest/download/updates.xml'
PACKAGE = 'CargoXXL-Chrome-Linux.crx'
NAMESPACE = 'http://www.google.com/update2/response'


def extension_id(key):
    der = subprocess.check_output(['openssl', 'pkey', '-in', str(key), '-pubout', '-outform', 'DER'])
    prefix = hashlib.sha256(der).hexdigest()[:32]
    return ''.join(chr(ord('a') + int(digit, 16)) for digit in prefix)


def contents(archive):
    with ZipFile(archive) as z:
        return {name: z.read(name) for name in z.namelist() if not name.endswith('/')}


def package(source, key, output, tag, expected_id):
    app_id = extension_id(key)
    if not re.fullmatch('[a-p]{32}', expected_id) or app_id != expected_id:
        raise ValueError('The signing key does not match the published extension ID')
    files = contents(source)
    manifest = json.loads(files['manifest.json'])
    version = manifest['version']
    if not re.fullmatch(r'[0-9]+(?:\.[0-9]+){1,3}', version) or tag != 'v' + version:
        raise ValueError('The release tag must match the extension version')
    if 'service_worker' not in manifest['background'] or 'update_url' in manifest or 'key' in manifest:
        raise ValueError('Expected the store-ready Chromium ZIP')
    manifest['update_url'] = UPDATES
    files['manifest.json'] = (json.dumps(manifest, ensure_ascii=False, indent=2) + '\n').encode()
    with TemporaryDirectory() as work:
        root = Path(work) / 'extension'
        for name, data in files.items():
            dest = root / name
            if not dest.resolve().is_relative_to(root):
                raise ValueError('Unsafe archive path')
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(data)
        # Keep the key and the browser profile outside the extension directory.
        subprocess.run(['google-chrome', '--user-data-dir=' + work + '/profile',
                        '--pack-extension=' + str(root), '--pack-extension-key=' + str(key.resolve()),
                        '--no-first-run', '--disable-background-networking'], check=True, timeout=60)
        packed = root.with_suffix('.crx')
        data = packed.read_bytes()
        if not data.startswith(b'Cr24\x03\x00\x00\x00') or contents(packed) != files:
            raise ValueError('Unexpected CRX format or packaged files')
        output.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(packed, output / PACKAGE)
    updates = ET.Element('gupdate', xmlns=NAMESPACE, protocol='2.0')
    app = ET.SubElement(updates, 'app', appid=app_id)
    ET.SubElement(app, 'updatecheck', codebase=f'{RELEASES}/download/{tag}/{PACKAGE}',
                  version=version, hash_sha256=hashlib.sha256(data).hexdigest(), size=str(len(data)))
    ET.indent(updates)
    ET.ElementTree(updates).write(output / 'updates.xml', encoding='utf-8', xml_declaration=True)
    print(f'Chrome Linux {version} · {app_id}')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', type=Path, default=Path('build/extensions/CargoXXL-Chromium.zip'))
    parser.add_argument('--output', type=Path, default=Path('build/linux'))
    parser.add_argument('--key', required=True, type=Path)
    parser.add_argument('--tag', required=True)
    parser.add_argument('--id', required=True)
    args = parser.parse_args()
    package(args.source, args.key, args.output, args.tag, args.id)
