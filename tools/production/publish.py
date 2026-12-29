"""Publish a signed archive to a dedicated private FTPS inbox."""
import ftplib
import hashlib
import hmac
import io
import os
from pathlib import Path
import re
import ssl
import subprocess
import time
import urllib.request


def main():
    env = os.environ
    revision = env['REVISION']
    key = env['SIGNING_KEY']
    if not re.fullmatch('[a-f0-9]{40}', revision) or not re.fullmatch('[a-f0-9]{64}', key):
        raise SystemExit('Missing or invalid production configuration')
    if not env['FTP_USER'] or not env['FTP_PASSWORD']:
        raise SystemExit('Missing FTPS credentials')
    archive = Path(env['RUNNER_TEMP']) / 'release.zip'
    with archive.open('rb') as stream:
        digest = hashlib.file_digest(stream, 'sha256').hexdigest()
    with ftplib.FTP_TLS(context=ssl.create_default_context(), timeout=120) as ftp:
        ftp.connect('edii.ir', 21)
        ftp.login(env['FTP_USER'], env['FTP_PASSWORD'])
        ftp.prot_p()
        if 'lifeos-inbox' not in ftp.nlst():
            raise SystemExit('Refusing to upload outside a marked private inbox')
        name = revision + '-' + os.urandom(8).hex()
        with archive.open('rb') as stream:
            ftp.storbinary('STOR ' + name + '.zip', stream, 65536)
        try:
            head = subprocess.check_output(
                ['gh', 'api', 'repos/' + env['GITHUB_REPOSITORY'] + '/commits/main', '--jq', '.sha'],
                env={'GH_TOKEN': env['GH_TOKEN'], 'PATH': env['PATH'], 'HOME': env['HOME']},
                text=True).strip()
            if head != revision:
                raise SystemExit('Superseded by another main push')
            payload = f'{name} {digest} {int(time.time())}'
            signature = hmac.new(key.encode(), payload.encode(), 'sha256').hexdigest()
            ftp.storbinary('STOR ' + name + '.part', io.BytesIO(f'{payload} {signature}'.encode()))
        except BaseException:
            ftp.delete(name + '.zip')
            raise
        ftp.rename(name + '.part', name + '.ready')
    for _ in range(50):
        time.sleep(10)
        try:
            with urllib.request.urlopen('https://life.edii.ir/login.php?verify=' + name, timeout=10) as response:
                if (response.status == 200 and response.headers.get('X-LifeOS-Release') == name
                        and b'/assets/vue/login.mjs' in response.read().lower()):
                    print('Verified production release', revision)
                    return
        except OSError:
            continue
    raise SystemExit('Production release not confirmed. Inspect the private installer log.')


if __name__ == '__main__':
    main()

