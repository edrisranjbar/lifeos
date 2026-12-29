<?php
declare(strict_types=1);

// CLI only. Place in a private directory beside public_html, outside the FTP jail.
if (PHP_SAPI !== 'cli') exit(1);
umask(0077);
$base = dirname(__DIR__);
$inbox = __DIR__.'/inbox';
$lock = fopen(__DIR__.'/deploy.lock', 'c');
if (!$lock || !flock($lock, LOCK_EX | LOCK_NB)) exit;
function check(bool $ok, string $reason): void {
    if (!$ok) throw new RuntimeException($reason);
}
function removeBuild(string $dir): void {
    global $base;
    check(dirname($dir) === $base && preg_match('/^build-[a-f0-9]{40}-[a-f0-9]{16}$/D', basename($dir)) === 1
        && str_replace(DIRECTORY_SEPARATOR,'/',realpath($dir)) === str_replace(DIRECTORY_SEPARATOR,'/',$dir), 'Unmanaged directory');
    $items = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($dir, FilesystemIterator::SKIP_DOTS), RecursiveIteratorIterator::CHILD_FIRST);
    foreach ($items as $file) {
        check($file->isLink() || !$file->isDir() ? unlink($file->getPathname()) : rmdir($file->getPathname()), 'Cleanup failed');
    }
    check(rmdir($dir), 'Directory cleanup failed');
}
function healthy(string $id): bool {
    $request = curl_init('https://life.edii.ir/login.php?verify='.$id);
    curl_setopt_array($request,[CURLOPT_TIMEOUT=>15,CURLOPT_RETURNTRANSFER=>true,CURLOPT_HEADER=>true]);
    $page = curl_exec($request);
    return curl_getinfo($request,CURLINFO_RESPONSE_CODE) === 200 && is_string($page)
        && stripos($page,'X-LifeOS-Release: '.$id)!==false && str_contains($page,'/assets/vue/login.mjs');
}
function deploy(string $ticket, string $id): void {
    global $base, $inbox;
    $key = trim(file_get_contents(__DIR__.'/signing.key'));
    check(preg_match('/^[a-f0-9]{64}$/D',$key)===1,'Invalid key');
    $fields = explode(' ',file_get_contents($ticket,false,null,0,256));
    check(count($fields)===4,'Invalid manifest');
    [$name,$digest,$time,$mac]=$fields;
    check($id===$name && ctype_digit($time) && abs(time()-(int)$time)<900
        && hash_equals(hash_hmac('sha256',"$name $digest $time",$key),$mac),'Invalid or expired signature');
    $zipPath="$inbox/$id.zip";
    $private=__DIR__."/$id.zip";
    check(!is_link($zipPath) && rename($zipPath,$private),'Missing archive');
    $dir="$base/build-$id";
    $pointer=__DIR__.'/current';
    $previous=is_file($pointer)?trim(file_get_contents($pointer)):'';
    $created=false;
    try {
        check(hash_equals($digest,hash_file('sha256',$private)),'Archive mismatch');
        check(!file_exists($dir) && mkdir($dir,0700),'Duplicate release');
        $created=true;
        $zip=new ZipArchive;
        check($zip->open($private)===true,'Invalid ZIP');
        for($i=0;$i<$zip->numFiles;$i++){
            $path=$zip->getNameIndex($i);
            check(!preg_match('~(^/|^\.|(^|/)\.\.(/|$)|\\\\|^config\.php$|^laravel/\.env$)~',$path),'Unexpected package path');
        }
        check($zip->extractTo($dir),'Failed to extract');
        $zip->close();
        foreach(['laravel/vendor/autoload.php','laravel/public/index.php','public_html/assets/vue-spa/entry.js','public_html/assets/vue/login.mjs'] as $file)
            check(is_file("$dir/$file") && filesize("$dir/$file")>0,'Incomplete build');
        $shared="$base/releaseb88e15d";
        check(is_file("$shared/config.php") && !file_exists("$dir/config.php"),'Missing private config');
        $config="<?php return require dirname(__DIR__).'/releaseb88e15d/config.php';";
        check(file_put_contents("$dir/config.php",$config)===strlen($config),'Config bridge failed');
        $controller="$dir/laravel/app/Http/Controllers/AssetController.php";
        $asset=file_get_contents($controller);
        $needle = '$relative = trim($path,';
        $music = 'if (preg_match("~^assets/music/[a-zA-Z0-9_-]+[.]mp3$~D",ltrim($path, "/"))) $root = '.var_export($shared.'/public_html',true).';';
        $asset=str_replace($needle,$music."\n        ".$needle,$asset,$changes);
        check($changes===1 && file_put_contents($controller,$asset)===strlen($asset),'Shared music mapping failed');
        // Keep server-specific paths and loaded keys identical across releases.
        foreach(['lib/secret_box.php'=>1,'laravel/app/Infrastructure/SessionKey.php'=>3,'laravel/app/Infrastructure/AttachmentStorage.php'=>3] as $file=>$depth){
            $old=file_get_contents("$shared/$file");
            $new=file_get_contents("$dir/$file");
            $needle='$root = dirname(__DIR__'.($depth===1?'':', 3').');';
            $custom = str_contains($old, ". '/public_html';");
            check($custom || str_contains($old,$needle),'Verify private storage mapping');
            $root=$custom?"$base/public_html":$shared;
            $new=str_replace($needle,'$root = '.var_export($root,true).';',$new,$count);
            check($count===1 && file_put_contents("$dir/$file",$new)===strlen($new),'Verify storage mapping');
        }
        foreach(['index.html','assets/workspace-boot.mjs'] as $file){
            $path="$dir/public_html/$file";
            $src=preg_replace('~(workspace-boot\.mjs|vue-spa/entry\.js)\?v=[a-zA-Z0-9_-]+~','$1?v='.$id,file_get_contents($path),-1,$count);
            check($count===1 && file_put_contents($path,$src)===strlen($src),'Asset version failed');
        }
        check(file_put_contents($pointer.'.tmp',$id)===strlen($id) && rename($pointer.'.tmp',$pointer),'Activation failed');
        try { $ok=healthy($id); } catch (Throwable) { $ok=false; }
        if(!$ok){
            if($previous==='') check(unlink($pointer),'Rollback failed');
            else check(file_put_contents($pointer.'.tmp',$previous)===strlen($previous) && rename($pointer.'.tmp',$pointer),'Rollback failed');
            throw new RuntimeException('Login check failed. Rolled back.');
        }
        if($previous!=='' && $previous!==$id) removeBuild("$base/build-$previous");
    } finally {
        unlink($private);
        if($created && (!is_file($pointer)||trim(file_get_contents($pointer))!==$id)) removeBuild($dir);
    }
}
foreach(glob($inbox.'/*.ready') as $ticket){
    $id=basename($ticket,'.ready');
    if(!preg_match('/^[a-f0-9]{40}-[a-f0-9]{16}$/D',$id)||is_link($ticket))continue;
    $claimed=__DIR__."/$id.ticket";
    if(!rename($ticket,$claimed))continue;
    try{deploy($claimed,$id);}finally{unlink($claimed);}
}
