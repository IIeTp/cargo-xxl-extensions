"""Build the two unpacked extensions and deterministic ZIPs from one source."""
import json
from pathlib import Path
import shutil
import subprocess
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / 'firefox'
OUT = ROOT / 'build' / 'extensions'
# Only runtime assets belong in the packages. Never copy a profile, database or tests.
FILES = """
    manifest.json readers.json protocol.js orders-adapter.js panel-calendar.js dewu-model.js dewu-view.js dewu-orders.js dewu-storage.js access.js profile.js work.js background.js server.js taobao-logistics.js deliver.js orders-page.js extract.js
    market.js market-page.js market-pages.js market-1688.js market-taobao.js panel.js panel-style.js popup.html popup.js settings.html diagnostics.js settings.js menu.css
    theme.css parcel.svg toolbar.svg pinduoduo.webp taobao.png 1688.webp AdwaitaSans-UI.woff2 AdwaitaSans-LICENSE
    dewu.html dewu.css dewu.jpg dewu.js dewu-window.js dewu-selection.js dewu-transfer.js dewu-core.js dewu-captcha-main.js
    LICENSE-pdd-status.txt
""".split()


def chromium(files):
    manifest = json.loads(files['manifest.json'])
    del manifest['browser_specific_settings']
    scripts = manifest['background']['scripts']
    manifest['background'] = {'service_worker': 'worker.js'}
    # Match Firefox's binary messages for the bundled WOFF2 font.
    manifest['message_serialization'] = 'structured_clone'
    files['worker.js'] = ("'use strict';\nimportScripts(" +
                          ', '.join(map(json.dumps, scripts)) + ");\n").encode()
    icons = {}
    for size in (16, 24, 32, 48, 64, 128):
        icon = 'toolbar.svg' if size <= 32 else 'parcel.svg'
        name = f'icons/{size}.png'
        # Chrome Web Store asks for 96px artwork on a transparent 128px canvas.
        source = files[icon]
        if size == 128:
            source = b'<svg xmlns="http://www.w3.org/2000/svg" viewBox="-16 -16 128 128">' + source + b'</svg>'
        files[name] = subprocess.check_output(
            ['rsvg-convert', '--width', str(size), '--height', str(size)], input=source)
        icons[str(size)] = name
    manifest['icons'] = icons
    manifest['action']['default_icon'] = {k: v for k, v in icons.items() if int(k) <= 48}
    files['manifest.json'] = (json.dumps(manifest, ensure_ascii=False, indent=2) + '\n').encode()


def package(browser, files):
    folder = OUT / f'CargoXXL-{browser}'
    if folder.exists():
        shutil.rmtree(folder)
    with ZipFile(folder.with_suffix('.zip'), 'w') as archive:
        for name, data in sorted(files.items()):
            path = folder / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(data)
            archive.writestr(ZipInfo(name), data, compress_type=ZIP_DEFLATED, compresslevel=9)
    print(browser, json.loads(files['manifest.json'])['version'], folder.relative_to(ROOT))


if __name__ == '__main__':
    OUT.mkdir(exist_ok=True, parents=True)
    common = {f: (SOURCE / f).read_bytes() for f in FILES}
    package('Firefox', common)
    chromium(common)
    package('Chromium', common)
