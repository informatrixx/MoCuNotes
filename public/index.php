<?php
declare(strict_types=1);

namespace MoCuNotes;

require dirname(__DIR__) . '/src/bootstrap.php';

header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: no-referrer');
header('X-Frame-Options: DENY');
header("Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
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
    if ($path === '/auth/login' && $method === 'GET') {
        header('Location: ' . (new Oidc())->start(), true, 303);
        exit;
    }
    if ($path === '/auth/callback' && $method === 'GET') {
        (new Oidc())->finish($db, $_GET);
        header('Location: /', true, 303);
        exit;
    }
    if (!is_string($path) || !str_starts_with($path, '/api/v1/')) {
        throw new Problem(404, 'Seite nicht gefunden');
    }
    $route = substr($path, strlen('/api/v1/'));
    if (!in_array($method, ['GET', 'POST', 'PATCH', 'PUT', 'DELETE'], true)) {
        throw new Problem(405, 'HTTP-Methode nicht unterstützt');
    }
    if ($route === 'logout' && $method === 'POST') {
        Auth::verifyCsrf();
        $_SESSION = [];
        session_destroy();
        answer(['ok' => true]);
    }
    $actor = Auth::actor($db, $method !== 'GET');
    $notes = new Notes($db, $actor);
    $calendar = new Calendar($notes);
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
            answer($notes->newArea(readBody()), 201);
        }
    }
    if ($route === 'users' && $method === 'GET') {
        $notes->web(true);
        answer(['items' => $db->all('SELECT id,name,email,subject,active,admin FROM users ORDER BY name,id')]);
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
                resource($notes->changeCalendar($area, null, readBody(), null), 201);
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
