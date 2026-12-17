<?php
declare(strict_types=1);

namespace MoCuNotes;

require dirname(__DIR__) . '/src/bootstrap.php';
require dirname(__DIR__) . '/src/Backups.php';

function verify(bool $condition): void
{
    if (!$condition) throw new \RuntimeException('Anhangstest fehlgeschlagen');
}

$dir = sys_get_temp_dir() . '/mocunotes-' . id();
mkdir($dir, 0700);
$path = $dir . '/notes.sqlite';
putenv('MOCU_DB=' . $path);
putenv('MOCU_STORAGE_DRIVER=local');
try {
    $db = new Db($path);
    $db->migrate();
    $store = new Storage();
    $backups = new Backups($db,$store);
    $user = id();
    $area = id();
    $other = id();
    $db->exec("INSERT INTO users(id,issuer,subject,name,email,active) VALUES (?,'test','test','Test','',1)",[$user]);
    foreach ([$area,$other] as $a) $db->exec("INSERT INTO areas(id,owner_id,name) VALUES (?,?,'Test')",[$a,$user]);
    $notes = new Notes($db,['id'=>$user,'channel'=>'web','auth_version'=>0]);
    $file = id();
    $key = Attachments::key($area,$file,'original');
    $store->put($key,__FILE__);
    $db->exec("INSERT INTO attachments(id,area_id,actor,name,size,digest,created_at,state) VALUES(?,?,?,'test',?,?,?,'ready')",
        [$file,$area,$user,filesize(__FILE__),hash_file('sha256',__FILE__),now()]);
    $input = ['title'=>'Datei','type'=>'task','attachment_ids'=>[$file]];
    try {
        $notes->createEntry($other,$input,id());
        verify(false);
    } catch (Problem $failure) {
        verify($failure->status === 409);
    }
    $entry = $notes->createEntry($area,$input,id());
    $entry = $notes->updateEntry($area,$entry['id'],['data'=>['done'=>true]],1);
    verify($entry['attachments'][0]['id'] === $file);
    $snapshot = $backups->nightly($path);
    try {
        $notes->updateEntry($area,$entry['id'],['attachment_ids'=>[]],1);
        verify(false);
    } catch (Problem $failure) {
        verify($failure->status === 412);
    }
    $notes->updateEntry($area,$entry['id'],['attachment_ids'=>[]],2);
    $backups->nightly($path);
    $backups->restore($snapshot,$dir . '/restored.sqlite');
    $db->exec("UPDATE attachments SET removed_at='2000-01-01' WHERE id=?",[$file]);
    $db->exec("UPDATE storage_backups SET started_at='2000-01-01'");
    $backups->nightly($path);
    verify(!$db->one('SELECT id FROM attachments'));
    verify(!file_exists($dir.'/objects/'.$key));
    echo "Anhänge, Versionskonflikt, Bereichsgrenzen, Wiederherstellung und Aufbewahrung geprüft.\n";
} finally {
    $iterator = new \RecursiveDirectoryIterator($dir, \FilesystemIterator::SKIP_DOTS);
    foreach (new \RecursiveIteratorIterator($iterator, \RecursiveIteratorIterator::CHILD_FIRST) as $item) {
        $item->isDir() ? rmdir($item->getPathname()) : unlink($item->getPathname());
    }
    rmdir($dir);
}
