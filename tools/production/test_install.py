import hashlib, hmac, os, subprocess, tempfile, time, zipfile
from pathlib import Path

source = Path(__file__).resolve().parent
key = 'a'*64
with tempfile.TemporaryDirectory() as tmp:
    root = Path(tmp)
    host = root/'lifeos-deploy'
    inbox = host/'inbox'
    inbox.mkdir(parents=True)
    (host/'signing.key').write_text(key)
    shared = root/'releaseb88e15d'
    shared.mkdir()
    (shared/'config.php').write_text('private')
    files = {'laravel/vendor/autoload.php':'php','laravel/public/index.php':'php',
             'public_html/assets/vue-spa/entry.js':'js','public_html/assets/vue/login.mjs':'js',
             'public_html/index.html':'workspace-boot.mjs?v=test',
             'public_html/assets/workspace-boot.mjs':'vue-spa/entry.js?v=test',
             'laravel/storage/framework/sessions/':'','laravel/storage/logs/':''}
    for path in ('lib/secret_box.php','laravel/app/Infrastructure/SessionKey.php','laravel/app/Infrastructure/AttachmentStorage.php'):
        f = shared/path
        f.parent.mkdir(exist_ok=True, parents=True)
        files[path] = (source.parents[1]/path).read_text()
        f.write_text(files[path])
    script = (source/'install.php').read_text().replace('$ok=healthy($id)',"$ok=getenv('HEALTH')==='ok'")
    if os.name=='nt':
        script=script.replace('symlink(', 'test_link(')
        script+='\nfunction test_link($from,$to){return is_dir($from)?mkdir($to):copy($from,$to);}\n'
    (host/'install.php').write_text(script)
    def run(i,health='ok',tamper=False):
        name='b'*40+'-'+f'{i:016x}'
        archive=inbox/(name+'.zip')
        with zipfile.ZipFile(archive,'w') as z:
            for path,data in files.items(): z.writestr(path,data)
        body=f'{name} {hashlib.sha256(archive.read_bytes()).hexdigest()} {int(time.time())}'
        mac=hmac.new(key.encode(),body.encode(),'sha256').hexdigest()
        if tamper: archive.write_bytes(b'changed')
        (inbox/(name+'.ready')).write_text(body+' '+mac)
        r=subprocess.run(['php',str(host/'install.php')],env={**os.environ,'HEALTH':health},capture_output=True)
        assert (r.returncode==0)==(health=='ok' and not tamper),r.stderr[:350]
        return name
    first=run(1)
    run(2,tamper=True)
    run(3,'fail')
    assert (host/'current').read_text()==first
    last=run(4)
    assert (host/'current').read_text()==last
    assert list(root.glob('build-*'))==[root/('build-'+last)]
    assert (shared/'config.php').read_text()=='private'
    print('Activation, tamper rejection, rollback and old release cleanup passed')
