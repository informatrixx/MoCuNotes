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
    $time = time();
    $clock = static function () use (&$time): int { return $time; };
    $backups = new Backups($db, $store, $clock);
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
    foreach (['thumb','image'] as $kind) {
        $store->put(Attachments::key($area,$file,$kind), __FILE__);
    }
    $db->exec('UPDATE attachments SET preview=1');
    $draft = $backups->nightly($path);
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
    // Simulate an interrupted run with a stored file but no SQLite catalog record.
    $orphan = 'backups/database/' . gmdate('Y-m-d\THis\Z', $time - 60) . '-' . hash_file('sha256',__FILE__) . '.sqlite';
    $store->put($orphan, __FILE__);
    $target = $dir . '/active.sqlite';
    $backups->restore($draft, $target);
    $active = new Db($target);
    $restored = new Backups($active, $store, $clock);
    $time += 25 * 3600;
    $restored->nightly($target);
    verify($active->one('SELECT state FROM attachments')['state'] === 'removed');
    $restored->restore($snapshot, $dir . '/newer.sqlite');
    foreach ([$draft, $snapshot, $orphan] as $object) {
        verify($active->one('SELECT 1 FROM storage_backups WHERE object_key=?', [$object]) !== null);
    }
    $time += 39 * 86400;
    $latest = $restored->nightly($target);
    verify(iterator_to_array($store->backupKeys(), false) === [$latest]);
    verify(!$active->one('SELECT id FROM attachments'));
    foreach (['original','thumb','image'] as $kind) {
        verify(!file_exists($dir.'/objects/'.Attachments::key($area,$file,$kind)));
    }
    echo "Anhänge, Versionskonflikt, Bereichsgrenzen, Wiederherstellung und Aufbewahrung geprüft.\n";
} finally {
    $iterator = new \RecursiveDirectoryIterator($dir, \FilesystemIterator::SKIP_DOTS);
    foreach (new \RecursiveIteratorIterator($iterator, \RecursiveIteratorIterator::CHILD_FIRST) as $item) {
        $item->isDir() ? rmdir($item->getPathname()) : unlink($item->getPathname());
    }
    rmdir($dir);
}
