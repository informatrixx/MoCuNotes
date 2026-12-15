<?php
declare(strict_types=1);

namespace MoCuNotes;

require dirname(__DIR__) . '/src/bootstrap.php';

function check(bool $condition, string $message): void
{
    if (!$condition) {
        throw new \RuntimeException($message);
    }
}

function call(string $route, int $status = 200, string $method = 'GET', ?array $body = null, string $user = 'owner', array $extra = []): mixed
{
    $headers = $extra;
    if (str_starts_with($user, 'mcn_')) {
        $headers[] = 'Authorization: Bearer ' . $user;
    } elseif ($user !== '') {
        $headers[] = 'Cookie: mocunotes_local=' . $GLOBALS['fixtures'][$user]['session'];
        if ($method !== 'GET' && $method !== 'HEAD') {
            $headers[] = 'X-CSRF-Token: ' . $GLOBALS['fixtures'][$user]['csrf'];
        }
    }
    $curl = curl_init($GLOBALS['origin'] . $route);
    if ($body !== null) {
        $headers[] = 'Content-Type: application/json';
        curl_setopt($curl, CURLOPT_POSTFIELDS, encode($body));
    }
    curl_setopt_array($curl, [
        CURLOPT_CUSTOMREQUEST => $method, CURLOPT_RETURNTRANSFER => true, CURLOPT_HTTPHEADER => $headers,
        CURLOPT_TIMEOUT => 5,
    ]);
    $result = curl_exec($curl);
    $actual = curl_getinfo($curl, CURLINFO_RESPONSE_CODE);
    check($actual === $status, "$method $route expected $status, received $actual " . (string)$result);
    if (str_contains(curl_getinfo($curl, CURLINFO_CONTENT_TYPE) ?: '', 'application/json')) {
        return decode($result);
    }
    return $result;
}

function api(string $route, int $status = 200, string $method = 'GET', ?array $body = null, string $user = 'owner', array $extra = []): array
{
    return call('/api/v1/' . $route, $status, $method, $body, $user, $extra);
}

$temp = sys_get_temp_dir() . '/mocunotes-' . id();
mkdir($temp, 0700);
$server = null;
try {
    $db = new Db($temp . '/notes.sqlite');
    $db->migrate();
    $db->migrate();
    $fixtures = [];
    foreach (['owner', 'reader', 'editor', 'admin'] as $name) {
        $user = $fixtures[$name] = ['id' => id(), 'session' => id(), 'csrf' => id()];
        $db->exec('INSERT INTO users VALUES (?,?,?,?,?,?,?)',
            [$user['id'], 'https://id.example.test/realms/mocu', $name, ucfirst($name), '', 1, (int)($name === 'admin')]);
        file_put_contents($temp . '/sess_' . $user['session'],
            'user_id|' . serialize($user['id']) . 'csrf|' . serialize($user['csrf']) . 'expires|' . serialize(time() + 3600));
    }
    $socket = stream_socket_server('tcp://127.0.0.1:0');
    $address = stream_socket_get_name($socket, false);
    fclose($socket);
    $origin = 'http://' . $address;
    $root = dirname(__DIR__);
    $server = proc_open([PHP_BINARY, '-d', 'session.save_path=' . $temp, '-S', $address, '-t', 'public', 'bin/router.php'],
        [0 => ['file', '/dev/null', 'r'], 1 => ['file', $temp . '/server.log', 'a'], 2 => ['file', $temp . '/server.log', 'a']],
        $pipes, $root, array_replace(getenv(), ['MOCU_DB' => $temp . '/notes.sqlite', 'MOCU_INSECURE_LOCAL' => '1']));
    for ($attempt = 0; $attempt < 50; $attempt++) {
        $probe = @stream_socket_client('tcp://' . $address, $number, $error, 0.1);
        if ($probe !== false) {
            fclose($probe);
            break;
        }
        usleep(30000);
    }

    call('/healthz');
    call('/', 200, user: '');
    call('/src/Auth.php', 404, user: '');
    call('/openapi.json', 200, user: '');
    api('me', 401, user: '');
    $area = api('areas', 201, 'POST', ['name' => 'Projekt']);
    $base = 'areas/' . $area['id'];
    $calendar = api($base . '/calendars')['items'][0]['id'];
    check(api('areas', user: 'admin')['items'] === [], 'Global admin inherited content rights');
    api($base . '/entries', 404, user: 'admin');
    api($base . '/members/' . $fixtures['reader']['id'], 200, 'PUT', ['role' => 'reader']);
    api($base . '/members/' . $fixtures['editor']['id'], 200, 'PUT', ['role' => 'editor']);
    api($base . '/members', 403, user: 'editor');
    call('/api/v1/areas', 403, 'POST', ['name' => 'CSRF'], '', ['Cookie: mocunotes_local=' . $fixtures['owner']['session']]);

    $read = api('tokens', 201, 'POST', ['name' => 'Lesen'], 'reader')['token'];
    $write = api('tokens', 201, 'POST', ['name' => 'Adapter', 'write' => true], 'editor');
    $token = $write['token'];
    $key = ['Idempotency-Key: demo-key-one'];
    $payload = ['type' => 'note', 'title' => 'Übergabe',
        'data' => ['format' => 'checklist', 'items' => [['text' => 'Türen schließen']], 'labels' => ['Büro']]];
    api($base . '/entries', 403, 'POST', $payload, $read, $key);
    api($base . '/entries', 403, 'POST', $payload, 'reader', $key);
    $note = api($base . '/entries', 201, 'POST', $payload, $token, $key);
    $notePath = $base . '/entries/' . $note['id'];
    check(api($base . '/entries', 201, 'POST', $payload, $token, $key)['id'] === $note['id'], 'Create retry duplicated entry');
    api($base . '/entries', 409, 'POST', array_replace($payload, ['title' => 'Konflikt']), $token, $key);
    check(count(api($base . '/entries?q=' . rawurlencode('TÜREN'), user: $read)['items']) === 1, 'Unicode search did not find checklist');
    check(count(api($base . '/entries?label=' . rawurlencode('Büro'))['items']) === 1, 'Label filter failed');
    api($notePath, 428, 'PATCH', ['title' => 'Neu'], $token);
    api($notePath, 200, 'PATCH', ['title' => 'Neu'], $token, ['If-Match: "1"']);
    api($notePath, 412, 'PATCH', ['archived' => true], $token, ['If-Match: "1"']);
    api($notePath, 200, 'PATCH', ['archived' => true], $token, ['If-Match: "2"']);
    check(api($base . '/entries')['items'] === [], 'Archived note is still in normal results');
    api($notePath, 200, 'PATCH', ['archived' => false], $token, ['If-Match: "3"']);

    $event = [
        'type' => 'event', 'title' => 'Sommerzeit', 'calendar_id' => $calendar,
        'data' => ['all_day' => false, 'start' => '2026-03-29T01:30:00+01:00',
            'end' => '2026-03-29T03:30:00+02:00', 'timezone' => 'Europe/Vienna'],
    ];
    $date = api($base . '/entries', 201, 'POST', $event, $token, ['Idempotency-Key: demo-event']);
    check($date['data']['end'] === '2026-03-29T01:30:00Z', 'UTC conversion failed');
    $agenda = api($base . '/agenda?from=2026-03-29&to=2026-03-30')['items'];
    check(count($agenda) === 1 && $agenda[0]['end'] === '2026-03-29T03:30:00+02:00', 'Agenda DST conversion failed');
    api($base . '/entries', 201, 'POST', ['type' => 'birthday', 'title' => 'Schaltgeburtstag',
        'calendar_id' => $calendar, 'data' => ['month_day' => '02-29', 'birth_year' => 2000]],
        $token, ['Idempotency-Key: demo-birthday']);
    $birthday = api($base . '/agenda?from=2027-02-28&to=2027-03-01')['items'];
    check(count($birthday) === 1 && $birthday[0]['start'] === '2027-02-28', 'Leap day policy not applied');
    $task = api($base . '/entries', 201, 'POST', [
        'type' => 'task', 'title' => 'Aufgabe', 'data' => ['due' => '2027-02-28'],
    ], $token, ['Idempotency-Key: demo-task']);
    api($base . '/entries/' . $task['id'], 200, 'PATCH', ['type' => 'task', 'data' => ['done' => true]], $token, ['If-Match: "1"']);

    $ics = call('/api/v1/' . $base . '/calendars/' . $calendar . '/ics');
    check(str_contains($ics, 'RRULE:FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=-1'), 'Leap birthday recurrence not exported');
    $otherCal = api($base . '/calendars', 201, 'POST', ['name' => 'Import'])['id'];
    $import = $base . '/calendars/' . $otherCal . '/import';
    $sample = str_replace('END:VCALENDAR', "BEGIN:VEVENT\r\nUID:weekly\r\nSUMMARY:Woche\r\nDTSTART;VALUE=DATE:20260601\r\nRRULE:FREQ=WEEKLY\r\nEND:VEVENT\r\nEND:VCALENDAR", $ics);
    $preview = api($import, 200, 'POST', ['ics' => $sample])['items'];
    check(array_count_values(array_column($preview, 'status')) === ['new' => 2, 'skipped' => 1], 'Import preview misclassified calendar entries');
    $imported = api($import, 200, 'POST', ['ics' => $sample, 'commit' => true])['items'];
    check(array_count_values(array_column($imported, 'status')) === ['imported' => 2, 'skipped' => 1], 'ICS import did not write expected records');
    $duplicate = api($import, 200, 'POST', ['ics' => $sample, 'commit' => true])['items'];
    check(array_count_values(array_column($duplicate, 'status')) === ['duplicate' => 2, 'skipped' => 1], 'ICS retry duplicated records');

    $optional = env('MOCU_PLAYWRIGHT_MODULE');
    if ($optional !== '') {
        $process = proc_open(['node', 'tests/browser.mjs'], [0 => STDIN, 1 => STDOUT, 2 => STDERR], $pipes, $root,
            array_replace(getenv(), ['MOCU_TEST_ORIGIN' => $origin, 'MOCU_TEST_SESSION' => $fixtures['owner']['session']]));
        check(proc_close($process) === 0, 'Browser test failed');
    }
    $process = proc_open(['node', 'tests/connector-http.mjs'], [0 => STDIN, 1 => STDOUT, 2 => STDERR], $pipes, $root,
        array_replace(getenv(), ['MOCU_TEST_ORIGIN' => $origin, 'MOCU_TEST_TOKEN' => $token, 'MOCU_TEST_AREA' => $area['id']]));
    check(proc_close($process) === 0, 'Connector HTTP test failed');

    api($base . '/members/' . $fixtures['editor']['id'], 200, 'PUT', ['role' => 'none']);
    api($notePath, 404, user: $token);
    api('users/' . $fixtures['reader']['id'], 200, 'PATCH', ['active' => false], 'admin');
    api('areas', 401, user: $read);
    api('areas', 403, user: 'reader');
    api('tokens/' . $write['id'], 200, 'DELETE', user: 'editor');
    api('areas', 401, user: $token);
    check($db->one('SELECT id FROM audit WHERE resource_id = ? AND channel = ?', [$note['id'], 'token']) !== null, 'Token write was not audited');

    $process = proc_open([PHP_BINARY, 'bin/manage.php', 'backup', $temp . '/backup.sqlite'],
        [0 => STDIN, 1 => STDOUT, 2 => STDERR], $pipes, $root, array_replace(getenv(), ['MOCU_DB' => $temp . '/notes.sqlite']));
    check(proc_close($process) === 0, 'Backup command failed');
    copy($temp . '/backup.sqlite', $temp . '/restored.sqlite');
    $restored = new Db($temp . '/restored.sqlite');
    check($restored->one('SELECT title FROM entries WHERE id = ?', [$note['id']])['title'] === 'Neu', 'Restored data not intact');
    echo "HTTP/API, Bereichsrechte, ICS, Agenda und Wiederherstellung erfolgreich.\n";
} catch (\Throwable $error) {
    fwrite(STDERR, $error . PHP_EOL . (is_file($temp . '/server.log') ? file_get_contents($temp . '/server.log') : ''));
    $exitCode = 1;
} finally {
    if (is_resource($server)) {
        proc_terminate($server);
        proc_close($server);
    }
    foreach (glob($temp . '/*') as $file) {
        unlink($file);
    }
    rmdir($temp);
}
exit($exitCode ?? 0);
