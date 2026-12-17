<?php
declare(strict_types=1);

namespace MoCuNotes;

require dirname(__DIR__) . '/src/bootstrap.php';

header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: no-referrer');
header('X-Frame-Options: DENY');
header("Content-Security-Policy: default-src 'self'; img-src 'self' blob:; script-src 'self'; style-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
header('Cache-Control: no-store');

function answer(mixed $value, int $status = 200): never
{
    $json = encode($value);
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    echo $json;
    exit;
}

function readBody(): array
{
    if (!preg_match('~^application/json(?:\s*;|$)~i', $_SERVER['CONTENT_TYPE'] ?? '')) {
        throw new Problem(415, 'application/json erwartet');
    }
    $raw = file_get_contents('php://input', false, null, 0, 2 * 1024 * 1024 + 1);
    if ($raw === false || strlen($raw) > 2 * 1024 * 1024) {
        throw new Problem(413, 'Die Anfrage ist zu groß');
    }
    try {
        $body = decode($raw);
    } catch (\JsonException) {
        throw new Problem(400, 'Ungültiges JSON');
    }
    if (!is_array($body) || !str_starts_with(ltrim($raw), '{')) {
        throw new Problem(400, 'JSON-Objekt erwartet');
    }
    return $body;
}

function version(): ?int
{
    $value = $_SERVER['HTTP_IF_MATCH'] ?? '';
    if ($value === '') {
        return null;
    }
    if (!preg_match('/^"([1-9][0-9]{0,15})"$/D', $value, $match)) {
        throw new Problem(400, 'Ungültiger If-Match-Wert');
    }
    return (int)$match[1];
}

function resource(array $value, int $status = 200): never
{
    header('ETag: "' . $value['version'] . '"');
    answer($value, $status);
}

$path = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH);
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

try {
    $base = basePath();
    if ($base !== '' && is_string($path)) {
        $path = str_starts_with($path, $base . '/') ? substr($path, strlen($base)) : null;
    }
    if ($method === 'GET' && $path === '/') {
        header('Content-Type: text/html; charset=utf-8');
        require __DIR__ . '/app.html';
        exit;
    }
    $db = new Db(env('MOCU_DB', dirname(__DIR__) . '/var/notes.sqlite'));
    if ($path === '/healthz' && $method === 'GET') {
        $db->exec('SELECT id FROM users LIMIT 1');
        answer(['status' => 'ok']);
    }
    if (!is_string($path) || !str_starts_with($path, '/api/v1/')) {
        throw new Problem(404, 'Seite nicht gefunden');
    }
    $route = substr($path, strlen('/api/v1/'));
    if (!in_array($method, ['GET', 'POST', 'PATCH', 'PUT', 'DELETE'], true)) {
        throw new Problem(405, 'HTTP-Methode nicht unterstützt');
    }
    if ($route === 'logout' && $method === 'POST') {
        Auth::signOut();
        answer(['ok' => true]);
    }
    if ($route === 'auth/csrf' && $method === 'GET') {
        answer(['csrf' => Auth::csrf()]);
    }
    $accounts = new Accounts($db);
    if ($method === 'POST' && in_array($route, ['auth/login', 'auth/password'], true)) {
        Auth::verifyCsrf();
        $input = readBody();
        $address = $_SERVER['REMOTE_ADDR'] ?? '';
        if ($route === 'auth/login') {
            $accounts->login($input, $address);
        } else {
            $accounts->setPassword($input, $address);
        }
        answer(['ok' => true]);
    }
    $actor = Auth::actor($db, $method !== 'GET');
    $notes = new Notes($db, $actor);
    $calendar = new Calendar($notes);
    if ($route === 'storage/status' && $method === 'GET') {
        $notes->web(true);
        answer(['last_backup' => $db->one('SELECT MAX(started_at) AS latest FROM storage_backups')['latest']]);
    }
    if ($method === 'PUT' && preg_match('~^areas/([a-f0-9]{32})/uploads$~D', $route, $parts)) {
        if (session_status() === PHP_SESSION_ACTIVE) session_write_close();
        answer((new Attachments($notes))->upload($parts[1]), 201);
    }
    if ($method === 'GET' && preg_match('~^areas/([a-f0-9]{32})/entries/([a-f0-9]{32})/attachments(?:/([a-f0-9]{32})/(original|thumb|image))?$~D', $route, $parts)) {
        if (session_status() === PHP_SESSION_ACTIVE) session_write_close();
        $files = new Attachments($notes);
        if (isset($parts[3])) $files->download($parts[1], $parts[2], $parts[3], $parts[4]);
        answer(['items' => $notes->entry($parts[1], $parts[2])['attachments']]);
    }
    if ($route === 'me' && $method === 'GET') {
        $notes->web();
        answer([
            'id' => $actor['id'], 'name' => $actor['name'], 'admin' => (bool)$actor['admin'],
            'timezone' => zone(env('MOCU_TIMEZONE', 'Europe/Vienna'))->getName(),
            'csrf' => Auth::csrf(),
        ]);
    }
    if ($route === 'areas') {
        if ($method === 'GET') {
            answer(['items' => $notes->areas()]);
        }
        if ($method === 'POST') {
            answer($notes->newArea(readBody(), $_SERVER['HTTP_IDEMPOTENCY_KEY'] ?? ''), 201);
        }
    }
    if ($method === 'PATCH' && preg_match('~^areas/([a-f0-9]{32})/appearance$~D', $route, $parts)) {
        answer($notes->updateAreaAppearance($parts[1], readBody()));
    }
    if ($method === 'GET' && preg_match('~^areas/([a-f0-9]{32})/labels$~D', $route, $parts)) {
        answer(['items' => $notes->labels($parts[1])]);
    }
    if ($route === 'users') {
        if ($method === 'GET') {
            $notes->web(true);
            answer(['items' => $db->all(
                'SELECT id,name,email,subject,active,admin,username,password_hash IS NOT NULL AS password_set
                 FROM users ORDER BY name,id'
            )]);
        }
        if ($method === 'POST') {
            answer($accounts->create(readBody(), $notes), 201);
        }
    }
    if ($method === 'POST' && preg_match('~^users/([a-f0-9]{32})/password-link$~D', $route, $parts)) {
        $input = readBody();
        $username = isset($input['username']) ? str($input['username'], 64, 'Benutzername') : null;
        answer($accounts->reset($parts[1], $username, $notes), 201);
    }
    if ($method === 'PATCH' && preg_match('~^users/([a-f0-9]{32})$~D', $route, $parts)) {
        answer($notes->setAccess($parts[1], readBody()));
    }
    if ($route === 'tokens') {
        $notes->web();
        if ($method === 'GET') {
            answer(['items' => $db->all(
                'SELECT id,name,can_write,expires_at,revoked FROM tokens WHERE user_id = ? ORDER BY expires_at DESC',
                [$actor['id']],
            )]);
        }
        if ($method === 'POST') {
            $input = readBody();
            $name = trim(str($input['name'] ?? null, 100, 'Name', true));
            $write = flag($input['write'] ?? false, 'write');
            $result = $db->write(function () use ($db, $notes, $actor, $name, $write): array {
                $notes->active();
                $id = id();
                $token = 'mcn_' . bin2hex(random_bytes(32));
                $expires = gmdate('Y-m-d\TH:i:s\Z', time() + 90 * 86400);
                $db->exec('INSERT INTO tokens (id,user_id,digest,name,can_write,expires_at) VALUES (?,?,?,?,?,?)',
                    [$id, $actor['id'], hash('sha256', $token), $name, (int)$write, $expires]);
                $notes->audit('token.create', $id);
                return ['id' => $id, 'token' => $token, 'expires_at' => $expires];
            });
            answer($result, 201);
        }
    }
    if ($method === 'DELETE' && preg_match('~^tokens/([a-f0-9]{32})$~D', $route, $parts)) {
        $notes->web();
        $db->write(function () use ($db, $notes, $actor, $parts): void {
            $notes->active();
            if (!$db->exec('UPDATE tokens SET revoked = 1 WHERE user_id = ? AND id = ?', [$actor['id'], $parts[1]])->rowCount()) {
                throw new Problem(404, 'Token nicht gefunden');
            }
            $notes->audit('token.revoke', $parts[1]);
        });
        answer(['ok' => true]);
    }
    if (preg_match('~^areas/([a-f0-9]{32})/(entries|members|calendars|agenda)(?:/([a-f0-9]{32})(?:/(ics|import))?)?$~D', $route, $parts)) {
        [, $area, $collection] = $parts;
        $item = $parts[3] ?? null;
        $operation = $parts[4] ?? null;
        if ($collection === 'members' && $operation === null) {
            if ($method === 'GET' && $item === null) {
                answer(['items' => $notes->members($area)]);
            }
            if ($method === 'PUT' && $item !== null) {
                answer($notes->share($area, $item, readBody()));
            }
        }
        if ($collection === 'entries' && $operation === null) {
            if ($method === 'GET') {
                if ($item !== null) {
                    resource($notes->entry($area, $item));
                }
                answer($notes->entries($area, $_GET));
            }
            if ($method === 'POST' && $item === null) {
                resource($notes->createEntry($area, readBody(), $_SERVER['HTTP_IDEMPOTENCY_KEY'] ?? ''), 201);
            }
            if ($method === 'PATCH' && $item !== null) {
                resource($notes->updateEntry($area, $item, readBody(), version()));
            }
        }
        if ($collection === 'agenda' && $method === 'GET' && $item === null) {
            answer(['items' => $calendar->agenda($area, $_GET)]);
        }
        if ($collection === 'calendars') {
            if ($item === null && $method === 'GET') {
                answer(['items' => $notes->calendars($area)]);
            }
            if ($item === null && $method === 'POST') {
                resource($notes->changeCalendar($area, null, readBody(), null, $_SERVER['HTTP_IDEMPOTENCY_KEY'] ?? ''), 201);
            }
            if ($item !== null && $operation === null && $method === 'PATCH') {
                resource($notes->changeCalendar($area, $item, readBody(), version()));
            }
            if ($item !== null && $operation === 'ics' && $method === 'GET') {
                $notes->web();
                $contents = $calendar->export($area, $item);
                header('Content-Type: text/calendar; charset=utf-8');
                header('Content-Disposition: attachment; filename="mocunotes.ics"');
                echo $contents;
                exit;
            }
            if ($item !== null && $operation === 'import' && $method === 'POST') {
                $input = readBody();
                $source = str($input['ics'] ?? null, 1024 * 1024, 'ICS', true);
                answer(['items' => $calendar->import($area, $item, $source, flag($input['commit'] ?? false, 'commit'))]);
            }
        }
    }
    throw new Problem(404, 'Endpunkt nicht gefunden');
} catch (Problem $failure) {
    if ($failure->status === 401 && isset($_SERVER['HTTP_AUTHORIZATION'])) {
        header('WWW-Authenticate: Bearer realm="MoCuNotes"');
    }
    answer(['error' => $failure->getMessage()], $failure->status);
} catch (\Throwable $failure) {
    error_log('MoCuNotes error: ' . get_class($failure) . ' at ' . basename($failure->getFile()) . ':' . $failure->getLine());
    answer(['error' => 'Interner Fehler'], 500);
}
