<?php
declare(strict_types=1);

namespace MoCuNotes;

final class Backups
{
    private const KEY = '~^backups/database/([0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{6}Z)-([a-f0-9]{64})\.sqlite$~D';

    public function __construct(private Db $db, private Storage $store, private ?\Closure $clock = null) {}

    public function nightly(string $path): string
    {
        $lock = fopen($path . '.backup.lock', 'c');
        if (!flock($lock, LOCK_EX | LOCK_NB)) throw new Problem(409, 'Sicherung läuft bereits');
        $time = $this->clock ? ($this->clock)() : time();
        $started = gmdate('Y-m-d\TH:i:s\Z', $time);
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
        } finally {
            unlink($temp);
        }
        $this->cleanup($key, $time);
        return $key;
    }

    private static function check(Db $db): void
    {
        if ($db->pdo->query('PRAGMA integrity_check')->fetchColumn() !== 'ok' || $db->one('PRAGMA foreign_key_check')) {
            throw new Problem(500, 'Sicherung beschädigt');
        }
    }

    private function cleanup(string $current, int $time): void
    {
        $cutoff = gmdate('Y-m-d\TH:i:s\Z', $time - 30*86400);
        $catalog = [];
        foreach ($this->store->backupKeys() as $key) {
            if (!preg_match(self::KEY, $key, $parts)) continue;
            $date = \DateTimeImmutable::createFromFormat('!Y-m-d\THis\Z', $parts[1], new \DateTimeZone('UTC'));
            if ($date && $date->format('Y-m-d\THis\Z') === $parts[1]) {
                $catalog[$key] = $date->format('Y-m-d\TH:i:s\Z');
            }
        }
        // Never prune on a failed or stale inventory.
        if (!isset($catalog[$current])) throw new Problem(502, 'Neue Sicherung fehlt im Speicherverzeichnis');
        foreach ($catalog as $key => $started) {
            if ($started < $cutoff) {
                $this->store->delete($key);
                unset($catalog[$key]);
            }
        }
        $this->db->write(function () use ($catalog, $time): void {
            $this->db->exec('DELETE FROM storage_backups');
            foreach ($catalog as $key => $started) {
                $this->db->exec('INSERT INTO storage_backups VALUES (?,?)', [$key, $started]);
            }
            // Start quarantine once for expired drafts and restored deletion markers.
            $this->db->exec("UPDATE attachments SET state='removed', removed_at=?
                WHERE (state IN ('ready','uploading') AND created_at < ?) OR (state='removed' AND removed_at IS NULL)",
                [gmdate('Y-m-d\TH:i:s\Z', $time), gmdate('Y-m-d\TH:i:s\Z', $time - 86400)]);
        });
        foreach ($this->db->all("SELECT * FROM attachments WHERE state='removed' AND removed_at < ?", [$cutoff]) as $file) {
            foreach (['original','thumb','image'] as $kind) {
                $this->store->delete(Attachments::key($file['area_id'],$file['id'],$kind));
            }
            $this->db->exec('DELETE FROM attachments WHERE id=?', [$file['id']]);
        }
    }

    public function restore(string $key, string $target): void
    {
        if (!preg_match(self::KEY, $key, $match)
            || !$target || file_exists($target) || is_link($target) || file_exists($target.'-wal') || file_exists($target.'-shm')) {
            throw new Problem(400, 'Gültiger Sicherungspfad und neuer Zieldateiname erforderlich');
        }
        $stream = $this->store->get($key,$match[2]);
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
            // A later restore may have reattached these files in still-retained backups.
            // Defer the new retention window until this copy first runs nightly.
            $snapshot->exec("UPDATE attachments SET removed_at=NULL WHERE state='removed'");
        } catch (\Throwable $failure) {
            unlink($target);
            throw $failure;
        }
    }
}
