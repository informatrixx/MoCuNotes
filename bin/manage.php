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
        case 'bootstrap-admin':
            $result = (new Accounts($db))->create(['username' => $argv[2] ?? null, 'name' => $argv[3] ?? null]);
            echo encode($result) . PHP_EOL;
            break;
        case 'password-link':
            echo encode((new Accounts($db))->reset($argv[2] ?? '', $argv[3] ?? null)) . PHP_EOL;
            break;
        case 'nightly':
        case 'restore':
            require_once dirname(__DIR__) . '/src/Backups.php';
            $backups = new Backups($db, new Storage());
            if ($argv[1] === 'nightly') {
                echo $backups->nightly($path) . PHP_EOL;
            } else {
                $backups->restore($argv[2] ?? '', $argv[3] ?? '');
                echo "Sicherung und Anhänge geprüft.\n";
            }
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
            throw new \RuntimeException('Verwendung: php bin/manage.php migrate | nightly | restore OBJEKT NEUE_DATEI | backup DATEI | bootstrap-admin BENUTZERNAME NAME | password-link KONTO-ID [BENUTZERNAME]');
    }
} catch (\Throwable $failure) {
    fwrite(STDERR, $failure->getMessage() . PHP_EOL);
    exit(1);
}
