<?php
declare(strict_types=1);

namespace MoCuNotes;

final class Backups
{
    public function __construct(private Db $db, private Storage $store) {}

    public function nightly(string $path): string
    {
        $lock = fopen($path . '.backup.lock', 'c');
        if (!flock($lock, LOCK_EX | LOCK_NB)) throw new Problem(409, 'Sicherung läuft bereits');
        $started = now();
        $temp = tempnam(dirname($path), 'snapshot-');
        try {
            $this->db->exec('VACUUM INTO ?', [$temp]);
            $snapshot = new Db($temp);
            self::check($snapshot);
            unset($snapshot);
            $digest = hash_file('sha256', $temp);
            $key = 'backups/database/' . str_replace(':','',$started) . '-' . $digest . '.sqlite';
            $this->store->put($key, $temp);
            $this->store->get($key, $digest);
            $this->db->exec('INSERT OR IGNORE INTO storage_backups VALUES (?,?)', [$key,$started]);
        } finally {
            unlink($temp);
        }
        $this->cleanup();
        return $key;
    }

    private static function check(Db $db): void
    {
        if ($db->pdo->query('PRAGMA integrity_check')->fetchColumn() !== 'ok' || $db->one('PRAGMA foreign_key_check')) {
            throw new Problem(500, 'Sicherung beschädigt');
        }
    }

    private function cleanup(): void
    {
        $cutoff = gmdate('Y-m-d\TH:i:s\Z', time() - 30*86400);
        foreach ($this->db->all('SELECT object_key FROM storage_backups WHERE started_at < ?', [$cutoff]) as $backup) {
            $key = $backup['object_key'];
            $this->store->delete($key);
            $this->db->exec('DELETE FROM storage_backups WHERE object_key=?', [$key]);
        }
        $pending = gmdate('Y-m-d\TH:i:s\Z', time() - 86400);
        // Claim expired drafts before contacting storage, preventing concurrent attachment.
        $this->db->exec("UPDATE attachments SET state='removed' WHERE state IN ('ready','uploading') AND created_at < ?", [$pending]);
        foreach ($this->db->all("SELECT * FROM attachments WHERE state='removed' AND (removed_at IS NULL OR removed_at < ?)", [$cutoff]) as $file) {
            foreach (['original','thumb','image'] as $kind) {
                $this->store->delete(Attachments::key($file['area_id'],$file['id'],$kind));
            }
            $this->db->exec('DELETE FROM attachments WHERE id=?', [$file['id']]);
        }
    }

    public function restore(string $key, string $target): void
    {
        if (!preg_match('~^backups/database/[0-9TZ-]+-([a-f0-9]{64})\.sqlite$~D', $key, $match)
            || !$target || file_exists($target) || is_link($target) || file_exists($target.'-wal') || file_exists($target.'-shm')) {
            throw new Problem(400, 'Gültiger Sicherungspfad und neuer Zieldateiname erforderlich');
        }
        $stream = $this->store->get($key,$match[1]);
        $output = fopen($target,'xb');
        if (!$output) throw new Problem(500,'Zieldatei nicht verfügbar');
        try {
            if (stream_copy_to_stream($stream,$output) !== fstat($stream)['size']) throw new Problem(500,'Schreibfehler');
            fclose($output);
            $snapshot = new Db($target);
            self::check($snapshot);
            foreach ($snapshot->all("SELECT * FROM attachments WHERE state='attached'") as $file) {
                foreach ($file['preview'] ? ['original','thumb','image'] : ['original'] as $kind) {
                    $this->store->get(Attachments::key($file['area_id'],$file['id'],$kind), $kind === 'original' ? $file['digest'] : null);
                }
            }
        } catch (\Throwable $failure) {
            unlink($target);
            throw $failure;
        }
    }
}
