<?php
declare(strict_types=1);

namespace MoCuNotes;

use PDO;
use PDOStatement;
use DateTimeZone;
use RuntimeException;
use Throwable;

final class Problem extends RuntimeException
{
    public function __construct(public readonly int $status, string $message)
    {
        parent::__construct($message);
    }
}

final class Db
{
    public readonly PDO $pdo;

    public function __construct(string $path)
    {
        $this->pdo = new PDO('sqlite:' . $path);
        $this->pdo->setAttribute(PDO::ATTR_DEFAULT_FETCH_MODE, PDO::FETCH_ASSOC);
        $this->pdo->exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000');
    }

    public function migrate(): void
    {
        $this->pdo->query('PRAGMA journal_mode = WAL')->fetchColumn();
        $this->pdo->exec('CREATE TABLE IF NOT EXISTS migrations (name TEXT PRIMARY KEY)');
        foreach (glob(dirname(__DIR__) . '/migrations/*.sql') as $path) {
            $this->write(function () use ($path): void {
                $name = basename($path);
                if (!$this->one('SELECT name FROM migrations WHERE name = ?', [$name])) {
                    $this->pdo->exec(file_get_contents($path));
                    $this->exec('INSERT INTO migrations VALUES (?)', [$name]);
                }
            });
        }
    }

    public function write(callable $run): mixed
    {
        $this->pdo->exec('BEGIN IMMEDIATE');
        try {
            $result = $run();
            $this->pdo->exec('COMMIT');
            return $result;
        } catch (Throwable $e) {
            $this->pdo->exec('ROLLBACK');
            throw $e;
        }
    }

    public function exec(string $sql, array $params = []): PDOStatement
    {
        $query = $this->pdo->prepare($sql);
        $query->execute($params);
        return $query;
    }

    public function one(string $sql, array $params = []): ?array
    {
        return $this->exec($sql, $params)->fetch() ?: null;
    }

    public function all(string $sql, array $params = []): array
    {
        return $this->exec($sql, $params)->fetchAll();
    }
}

function env(string $key, string $default = ''): string
{
    $value = getenv($key);
    return $value === false ? $default : $value;
}

function basePath(): string
{
    $path = parse_url(env('MOCU_BASE_URL'), PHP_URL_PATH);
    if ($path === false || ($path !== null && !preg_match('~^(?:/[A-Za-z0-9_-]+)*/?$~D', $path))) {
        throw new RuntimeException('Ungültiger Basispfad');
    }
    return rtrim($path ?? '', '/');
}

function id(): string
{
    return bin2hex(random_bytes(16));
}

function now(): string
{
    return gmdate('Y-m-d\TH:i:s\Z');
}

function encode(mixed $value): string
{
    return json_encode($value, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
}

function decode(string $value): mixed
{
    return json_decode($value, true, 64, JSON_THROW_ON_ERROR);
}

function str(mixed $value, int $max, string $field, bool $required = false): string
{
    if (!is_string($value) || !mb_check_encoding($value, 'UTF-8') || mb_strlen($value) > $max
        || ($required && trim($value) === '')) {
        throw new Problem(422, 'Ungültiges Feld: ' . $field);
    }
    return $value;
}

function flag(mixed $value, string $field): bool
{
    if (!is_bool($value)) {
        throw new Problem(422, 'Ungültiges Feld: ' . $field);
    }
    return $value;
}

function dateOnly(mixed $value): string
{
    $date = str($value, 10, 'Datum', true);
    if (!preg_match('/^(\d{4})-(\d{2})-(\d{2})$/D', $date, $parts)
        || !checkdate((int)$parts[2], (int)$parts[3], (int)$parts[1])) {
        throw new Problem(422, 'Ungültiges Datum');
    }
    return $date;
}

function zone(mixed $value): DateTimeZone
{
    $name = str($value, 64, 'Zeitzone', true);
    if (!in_array($name, DateTimeZone::listIdentifiers(DateTimeZone::ALL_WITH_BC), true)) {
        throw new Problem(422, 'Unbekannte Zeitzone');
    }
    return new DateTimeZone($name);
}

function instant(mixed $value): string
{
    $value = str($value, 25, 'Zeitpunkt', true);
    if (!preg_match('/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:Z|[+-](?:0\d|1[0-4]):[0-5]\d)$/D', $value)) {
        throw new Problem(422, 'Zeitpunkt mit Sekunden und UTC-Offset erwartet');
    }
    dateOnly(substr($value, 0, 10));
    return (new \DateTimeImmutable($value))->setTimezone(new \DateTimeZone('UTC'))->format('Y-m-d\TH:i:s\Z');
}
