#!/usr/bin/env python3
import argparse
import base64
import hashlib
import gzip
import io
import json
import urllib.request
import zipfile
from pathlib import Path

NODE_VERSION = '24.22.2'
WEBVIEW_SDK = '1.0.4314.35'
LIMIT = 256 * 1024 * 1024


def download(url, destination):
    destination = Path(destination)
    temporary = destination.with_suffix(destination.suffix + '.part')
    total = 0
    try:
        with urllib.request.urlopen(url, timeout=60) as response, temporary.open('wb') as output:
            while block := response.read(1024 * 1024):
                total += len(block)
                if total > LIMIT:
                    raise RuntimeError('Build input exceeded the download limit.')
                output.write(block)
        temporary.replace(destination)
    finally:
        temporary.unlink(missing_ok=True)
    return destination


def fetch_text(url):
    with urllib.request.urlopen(url, timeout=60) as response:
        data = response.read(1024 * 1024 + 1)
    if data.startswith(b'\x1f\x8b'):
        with gzip.GzipFile(fileobj=io.BytesIO(data)) as compressed:
            data = compressed.read(1024 * 1024 + 1)
    if len(data) > 1024 * 1024:
        raise RuntimeError('Checksum response exceeded the download limit.')
    return data.decode('utf8')


def prepare(directory):
    directory = Path(directory)
    directory.mkdir(parents=True, exist_ok=True)
    node_name = f'node-v{NODE_VERSION}-win-x64.zip'
    node_url = f'https://nodejs.org/dist/v{NODE_VERSION}/'
    checksums = dict(line.split(maxsplit=1)[::-1] for line in fetch_text(node_url + 'SHASUMS256.txt').splitlines() if line.strip())
    expected = checksums.get(node_name)
    if not expected or len(expected) != 64:
        raise RuntimeError('The Node archive checksum is missing.')
    archive = download(node_url + node_name, directory / node_name)
    if hashlib.sha256(archive.read_bytes()).hexdigest() != expected:
        raise RuntimeError('The Node archive checksum differs.')
    with zipfile.ZipFile(archive) as package:
        prefix = f'node-v{NODE_VERSION}-win-x64/'
        (directory / 'EpikRuntime.exe').write_bytes(package.read(prefix + 'node.exe'))
        (directory / 'NODE-LICENSE').write_bytes(package.read(prefix + 'LICENSE'))

    sdk_url = f'https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/{WEBVIEW_SDK}/microsoft.web.webview2.{WEBVIEW_SDK}.nupkg'
    sdk = download(sdk_url, directory / 'webview2.zip')
    registration = json.loads(fetch_text(f'https://api.nuget.org/v3/registration5-semver1/microsoft.web.webview2/{WEBVIEW_SDK}.json'))
    catalog_url = registration.get('catalogEntry', '')
    if not isinstance(catalog_url, str) or not catalog_url.startswith('https://api.nuget.org/v3/catalog0/'):
        raise RuntimeError('The WebView2 catalog address is invalid.')
    catalog = json.loads(fetch_text(catalog_url))
    if catalog.get('packageHashAlgorithm') != 'SHA512':
        raise RuntimeError('The WebView2 package hash algorithm is invalid.')
    expected_sdk = catalog.get('packageHash')
    if base64.b64encode(hashlib.sha512(sdk.read_bytes()).digest()).decode() != expected_sdk:
        raise RuntimeError('The WebView2 SDK checksum differs.')
    with zipfile.ZipFile(sdk) as package:
        (directory / 'WebView2Loader.dll').write_bytes(package.read('build/native/x64/WebView2Loader.dll'))
    download('https://go.microsoft.com/fwlink/p/?LinkId=2124703', directory / 'MicrosoftEdgeWebview2Setup.exe')
    for name in ['EpikRuntime.exe', 'WebView2Loader.dll', 'MicrosoftEdgeWebview2Setup.exe']:
        if (directory / name).read_bytes()[:2] != b'MZ':
            raise RuntimeError('Expected a Windows binary: ' + name)
    result = {'nodeVersion': NODE_VERSION, 'webViewSDK': WEBVIEW_SDK,
              'runtimeSha256': hashlib.sha256((directory / 'EpikRuntime.exe').read_bytes()).hexdigest()}
    (directory / 'inputs.json').write_text(json.dumps(result, indent=2) + '\n')
    return result


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('directory', type=Path)
    print(json.dumps(prepare(parser.parse_args().directory)))
