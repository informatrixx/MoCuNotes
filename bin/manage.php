<?php
declare(strict_types=1);

namespace MoCuNotes;

require dirname(__DIR__) . '/src/bootstrap.php';

try {
    $path = env('MOCU_DB', dirname(__DIR__) . '/var/notes.sqlite');
    if (!is_dir(dirname($path)) && !mkdir(dirname($path), 0700, true)) {
        throw new \RuntimeException('Datenverzeichnis konnte nicht erstellt werden');
    }
    umask(0077);
    $db = new Db($path);
    switch ($argv[1] ?? '') {
        case 'migrate':
            $db->migrate();
            echo "Migrationen angewendet.\n";
            break;
        case 'backup':
            $target = $argv[2] ?? '';
            if ($target === '' || !is_dir(dirname($target)) || file_exists($target) || is_link($target)) {
                throw new \RuntimeException('Ein neuer Backup-Dateipfad in einem vorhandenen Verzeichnis ist erforderlich');
            }
            $db->exec('VACUUM INTO ?', [$target]);
            $backup = new Db($target);
            if ($backup->pdo->query('PRAGMA integrity_check')->fetchColumn() !== 'ok') {
                throw new \RuntimeException('SQLite meldet ein Integritätsproblem im Backup');
            }
            echo "Backup erstellt und geprüft.\n";
            break;
        default:
            throw new \RuntimeException('Verwendung: php bin/manage.php migrate | backup DATEI');
    }
} catch (\Throwable $failure) {
    fwrite(STDERR, $failure->getMessage() . PHP_EOL);
    exit(1);
}
