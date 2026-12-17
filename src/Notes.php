<?php
declare(strict_types=1);

namespace MoCuNotes;

final class Notes
{
    public const TYPES = ['note', 'task', 'event', 'birthday'];

    public function __construct(public readonly Db $db, public readonly array $actor)
    {
    }

    public function active(): void
    {
        $user = $this->db->one('SELECT active,auth_version FROM users WHERE id = ?', [$this->actor['id']]);
        if (!$user || !$user['active']) {
            throw new Problem(403, 'MoCuNotes-Zugang gesperrt');
        }
        if ($this->actor['channel'] === 'web' && (int)$user['auth_version'] !== (int)$this->actor['auth_version']) {
            throw new Problem(401, 'Bitte erneut anmelden');
        }
        if ($this->actor['channel'] === 'token' && !$this->db->one(
            'SELECT id FROM tokens WHERE id = ? AND revoked = 0 AND expires_at > ?',
            [$this->actor['token_id'], now()],
        )) {
            throw new Problem(401, 'API-Zugang abgelaufen oder widerrufen');
        }
    }

    public function web(bool $admin = false): void
    {
        if ($this->actor['channel'] !== 'web' || ($admin && !$this->actor['admin'])) {
            throw new Problem(403, 'Diese Funktion erfordert eine berechtigte Web-Sitzung');
        }
    }

    public function audit(string $action, string $resource): void
    {
        $this->db->exec('INSERT INTO audit (occurred_at,actor,channel,action,resource_id) VALUES (?,?,?,?,?)',
            [now(), $this->actor['id'], $this->actor['channel'], $action, $resource]);
    }

    public function areas(): array
    {
        return $this->db->all(
            "SELECT a.id,a.name,a.icon,a.color,a.background,CASE WHEN a.owner_id = ? THEN 'owner' ELSE m.role END AS role
             FROM areas a LEFT JOIN memberships m ON m.area_id = a.id AND m.user_id = ?
             WHERE a.owner_id = ? OR m.user_id IS NOT NULL ORDER BY a.name,a.id",
            array_fill(0, 3, $this->actor['id']),
        );
    }

    public function area(string $id, string $need = 'reader'): array
    {
        $area = $this->db->one(
            "SELECT a.*,CASE WHEN a.owner_id = ? THEN 'owner' ELSE m.role END AS role
             FROM areas a LEFT JOIN memberships m ON m.area_id = a.id AND m.user_id = ? WHERE a.id = ?",
            [$this->actor['id'], $this->actor['id'], $id],
        );
        if (!isset($area['role'])) {
            throw new Problem(404, 'Bereich nicht gefunden');
        }
        $ranks = ['reader' => 1, 'editor' => 2, 'owner' => 3];
        if ($ranks[$area['role']] < $ranks[$need]) {
            throw new Problem(403, 'Unzureichende Bereichsrechte');
        }
        return $area;
    }

    public function newArea(array $input, string $key = ''): array
    {
        $token = $this->actor['token_id'] ?? null;
        if ($token !== null && !preg_match('/^[a-zA-Z0-9._:-]{8,100}$/D', $key)) {
            throw new Problem(422, 'Idempotency-Key ist erforderlich');
        }
        $name = trim(str($input['name'] ?? null, 120, 'Name', true));
        $appearance = array_intersect_key($input, ['icon' => true, 'color' => true, 'background' => true]);
        if ($appearance !== []) {
            $this->web();
        }
        [$icon, $color, $background] = self::areaAppearance($appearance);
        return $this->db->write(function () use ($name, $token, $key, $icon, $color, $background): array {
            $this->active();
            if ($token !== null) {
                $request = $this->db->one('SELECT area_id,name FROM area_requests WHERE token_id = ? AND request_key = ?', [$token, $key]);
                if ($request) {
                    if ($request['name'] !== $name) {
                        throw new Problem(409, 'Idempotency-Key wurde bereits für einen anderen Inhalt verwendet');
                    }
                    return ['id' => $request['area_id'], 'name' => $name, 'role' => 'owner'];
                }
            }
            $area = id();
            $this->db->exec('INSERT INTO areas (id,owner_id,name,icon,color,background) VALUES (?,?,?,?,?,?)',
                [$area, $this->actor['id'], $name, $icon, $color, $background]);
            $this->db->exec('INSERT INTO calendars (id,area_id,name) VALUES (?,?,?)', [id(), $area, 'Kalender']);
            $this->audit('area.create', $area);
            if ($token !== null) {
                $this->db->exec('INSERT INTO area_requests (token_id,request_key,name,area_id) VALUES (?,?,?,?)',
                    [$token, $key, $name, $area]);
            }
            return ['id' => $area, 'name' => $name, 'role' => 'owner'];
        });
    }

    private static function areaAppearance(array $input): array
    {
        ['icon' => $icon, 'color' => $color, 'background' => $background] =
            $input + ['icon' => 'folder', 'color' => '#6545af', 'background' => null];
        static $icons;
        if ($icons === null) {
            $catalog = decode(file_get_contents(dirname(__DIR__) . '/public/assets/area-icons.json'));
            $icons = array_column(array_merge(...array_values($catalog)), 0);
        }
        if (!in_array($icon, $icons, true)) {
            throw new Problem(422, 'Unbekanntes Bereichssymbol');
        }
        if (!is_string($color) || !preg_match('/^#[0-9a-f]{6}$/iD', $color)) {
            throw new Problem(422, 'Ungültige Symbolfarbe');
        }
        if ($background !== null && $background !== 'transparent'
            && (!is_string($background) || !preg_match('/^#[0-9a-f]{6}$/iD', $background))) {
            throw new Problem(422, 'Ungültige Hintergrundfarbe');
        }
        return [$icon, strtolower($color), $background === null ? null : strtolower($background)];
    }

    public function updateAreaAppearance(string $id, array $input): array
    {
        $this->web();
        return $this->db->write(function () use ($id, $input): array {
            $this->active();
            $area = $this->area($id, 'owner');
            [$icon, $color, $background] = self::areaAppearance($input + $area);
            $this->db->exec('UPDATE areas SET icon = ?,color = ?,background = ? WHERE id = ?', [$icon, $color, $background, $id]);
            $this->audit('area.appearance', $id);
            return ['id' => $id, 'icon' => $icon, 'color' => $color, 'background' => $background];
        });
    }

    public function members(string $area): array
    {
        $this->web();
        $this->area($area, 'owner');
        return $this->db->all(
            'SELECT u.id,u.name,u.email,u.active,m.role FROM users u
             LEFT JOIN memberships m ON m.user_id = u.id AND m.area_id = ?
             WHERE u.id != ? AND (u.active = 1 OR m.role IS NOT NULL) ORDER BY u.name,u.id',
            [$area, $this->actor['id']],
        );
    }

    public function share(string $area, string $user, array $input): array
    {
        $this->web();
        $role = $input['role'] ?? '';
        if (!in_array($role, ['reader', 'editor', 'none'], true) || $user === $this->actor['id']) {
            throw new Problem(422, 'Ungültige Freigabe');
        }
        return $this->db->write(function () use ($area, $user, $role): array {
            $this->active();
            $this->area($area, 'owner');
            if ($role === 'none') {
                $this->db->exec('DELETE FROM memberships WHERE area_id = ? AND user_id = ?', [$area, $user]);
            } else {
                if (!$this->db->one('SELECT id FROM users WHERE id = ? AND active = 1', [$user])) {
                    throw new Problem(404, 'Freigeschaltetes Konto nicht gefunden');
                }
                $this->db->exec(
                    'INSERT INTO memberships VALUES (?,?,?) ON CONFLICT(area_id,user_id) DO UPDATE SET role = excluded.role',
                    [$area, $user, $role],
                );
            }
            $this->audit('area.share.' . $role . '.' . $user, $area);
            return ['id' => $user, 'role' => $role];
        });
    }

    public function setAccess(string $user, array $input): array
    {
        $this->web(true);
        $active = flag($input['active'] ?? null, 'active');
        return $this->db->write(function () use ($user, $active): array {
            $this->active();
            if ($user === $this->actor['id'] && !$active) {
                throw new Problem(409, 'Das eigene Administratorkonto kann nicht gesperrt werden');
            }
            if (!$this->db->exec('UPDATE users SET active = ? WHERE id = ?', [(int)$active, $user])->rowCount()) {
                throw new Problem(404, 'Konto nicht gefunden');
            }
            if (!$active) {
                $this->db->exec('UPDATE users SET auth_version = auth_version + 1 WHERE id = ?', [$user]);
                $this->db->exec('UPDATE tokens SET revoked = 1 WHERE user_id = ?', [$user]);
                $this->db->exec('DELETE FROM password_links WHERE user_id = ?', [$user]);
            }
            $this->audit($active ? 'user.enable' : 'user.disable', $user);
            return ['id' => $user, 'active' => $active];
        });
    }

    public function calendars(string $area): array
    {
        $this->area($area);
        return $this->db->all('SELECT id,name,archived,version FROM calendars WHERE area_id = ? ORDER BY name,id', [$area]);
    }

    public function changeCalendar(string $area, ?string $calendar, array $input, ?int $version, string $key = ''): array
    {
        $token = $calendar === null && $key !== '' ? ($this->actor['token_id'] ?? null) : null;
        if ($token !== null && !preg_match('/^[a-zA-Z0-9._:-]{8,100}$/D', $key)) {
            throw new Problem(422, 'Ungültiger Idempotency-Key');
        }
        return $this->db->write(function () use ($area, $calendar, $input, $version, $key, $token): array {
            $this->active();
            $this->area($area, 'editor');
            if ($calendar === null) {
                $name = trim(str($input['name'] ?? null, 120, 'Name', true));
                if ($token !== null) {
                    $request = $this->db->one(
                        'SELECT calendar_id,name FROM calendar_requests WHERE token_id = ? AND area_id = ? AND request_key = ?',
                        [$token, $area, $key],
                    );
                    if ($request) {
                        if ($request['name'] !== $name) {
                            throw new Problem(409, 'Idempotency-Key wurde bereits für einen anderen Inhalt verwendet');
                        }
                        return $this->calendar($area, $request['calendar_id']);
                    }
                }
                $calendar = id();
                $this->db->exec('INSERT INTO calendars (id,area_id,name) VALUES (?,?,?)', [$calendar, $area, $name]);
                $this->audit('calendar.create', $calendar);
                if ($token !== null) {
                    $this->db->exec(
                        'INSERT INTO calendar_requests (token_id,area_id,request_key,name,calendar_id) VALUES (?,?,?,?,?)',
                        [$token, $area, $key, $name, $calendar],
                    );
                }
            } else {
                $old = $this->calendar($area, $calendar);
                $this->matchVersion($old, $version);
                $name = trim(str($input['name'] ?? $old['name'], 120, 'Name', true));
                $archived = flag($input['archived'] ?? (bool)$old['archived'], 'archived');
                $this->db->exec('UPDATE calendars SET name = ?, archived = ?, version = version + 1 WHERE id = ?',
                    [$name, (int)$archived, $calendar]);
                $this->audit('calendar.update', $calendar);
            }
            return $this->calendar($area, $calendar);
        });
    }

    public function calendar(string $area, string $calendar): array
    {
        return $this->db->one('SELECT id,name,archived,version FROM calendars WHERE area_id = ? AND id = ?', [$area, $calendar])
            ?? throw new Problem(404, 'Kalender nicht gefunden');
    }

    private function matchVersion(array $old, ?int $version): void
    {
        if ($version === null) {
            throw new Problem(428, 'Die aktuelle Version ist erforderlich');
        }
        if ($version !== (int)$old['version']) {
            throw new Problem(412, 'Der Eintrag wurde inzwischen geändert. Bitte neu laden.');
        }
    }

    public function entry(string $area, string $id): array
    {
        $this->area($area);
        return $this->present($this->row($area, $id));
    }

    private function row(string $area, string $id): array
    {
        return $this->db->one('SELECT * FROM entries WHERE area_id = ? AND id = ?', [$area, $id])
            ?? throw new Problem(404, 'Eintrag nicht gefunden');
    }

    public function present(array $row): array
    {
        unset($row['search_text']);
        $row['attachments'] = (new Attachments($this))->items($row['id']);
        $row['archived'] = (bool)$row['archived'];
        return array_replace($row, ['data' => decode($row['data'])]);
    }

    public function labels(string $area): array
    {
        $this->area($area);
        $rows = $this->db->all(
            "SELECT DISTINCT label.value AS name
             FROM entries JOIN json_each(entries.data, '$.labels') AS label
             WHERE area_id = ? AND label.type = 'text'
             ORDER BY name COLLATE NOCASE,name",
            [$area],
        );
        return array_column($rows, 'name');
    }

    public function entries(string $area, array $query): array
    {
        $this->area($area);
        $conditions = ['area_id = ?', 'archived = ?'];
        $params = [$area, ($query['archived'] ?? '0') === '1' ? 1 : 0];
        if (isset($query['type']) && $query['type'] !== '') {
            if (!in_array($query['type'], self::TYPES, true)) {
                throw new Problem(422, 'Unbekannter Eintragstyp');
            }
            $conditions[] = 'type = ?';
            $params[] = $query['type'];
        }
        $q = trim(str($query['q'] ?? '', 200, 'Suche'));
        if ($q !== '') {
            $conditions[] = 'instr(search_text, ?) > 0';
            $params[] = mb_strtolower($q);
        }
        if (($query['label'] ?? '') !== '') {
            $conditions[] = "EXISTS (SELECT 1 FROM json_each(entries.data, '$.labels') WHERE value = ?)";
            $params[] = str($query['label'], 40, 'Label');
        }
        $offset = max(0, min(10000000, (int)($query['offset'] ?? 0)));
        $limit = max(1, min(100, (int)($query['limit'] ?? 40)));
        $rows = $this->db->all(
            'SELECT * FROM entries WHERE ' . implode(' AND ', $conditions)
            . " ORDER BY coalesce(json_extract(data,'$.pinned'),0) DESC,updated_at DESC,id LIMIT " . ($limit + 1) . " OFFSET " . $offset,
            $params,
        );
        return [
            'items' => array_map($this->present(...), array_slice($rows, 0, $limit)),
            'next_offset' => count($rows) > $limit ? $offset + $limit : null,
        ];
    }

    private function normalized(string $area, string $type, array $input): array
    {
        $fields = $input['data'] ?? [];
        if (!is_array($fields) || !in_array($type, self::TYPES, true)) {
            throw new Problem(422, 'Ungültiger Eintragstyp oder Inhalt');
        }
        $title = trim(str($input['title'] ?? null, 200, 'Titel', true));
        $labels = $fields['labels'] ?? [];
        if (!is_array($labels) || !array_is_list($labels) || count($labels) > 20) {
            throw new Problem(422, 'Maximal 20 Labels sind möglich');
        }
        $data = [
            'text' => str($fields['text'] ?? '', 40000, 'Text'),
            'labels' => array_values(array_unique(array_map(
                fn($label) => trim(str($label, 40, 'Label', true)), $labels
            ))),
            'pinned' => flag($fields['pinned'] ?? false, 'pinned'),
        ];
        $calendar = null;
        switch ($type) {
            case 'note':
                $content = array_key_exists('blocks', $fields)
                    ? NoteContent::rich($fields['blocks'])
                    : NoteContent::legacy($fields);
                $data = array_replace($data, $content);
                break;
            case 'task':
                $data['due'] = ($fields['due'] ?? null) === null ? null : dateOnly($fields['due']);
                $data['done'] = flag($fields['done'] ?? false, 'done');
                break;
            case 'event':
                $data['all_day'] = flag($fields['all_day'] ?? false, 'all_day');
                $data['start'] = $data['all_day'] ? dateOnly($fields['start'] ?? null) : instant($fields['start'] ?? null);
                $data['end'] = $data['all_day'] ? dateOnly($fields['end'] ?? null) : instant($fields['end'] ?? null);
                if ($data['start'] >= $data['end']) {
                    throw new Problem(422, 'Das Ende muss nach dem Beginn liegen');
                }
                $data['timezone'] = $data['all_day'] ? null : zone($fields['timezone'] ?? env('MOCU_TIMEZONE', 'Europe/Vienna'))->getName();
                break;
            case 'birthday':
                $value = str($fields['month_day'] ?? null, 5, 'Geburtstag', true);
                dateOnly('2000-' . $value);
                $year = $fields['birth_year'] ?? null;
                if ($year !== null && (!is_int($year) || $year < 1 || $year > (int)gmdate('Y'))) {
                    throw new Problem(422, 'Ungültiges Geburtsjahr');
                }
                if ($year !== null) {
                    dateOnly(sprintf('%04d-%s', $year, $value));
                }
                $data['month_day'] = $value;
                $data['birth_year'] = $year;
                break;
        }
        if ($type === 'event' || $type === 'birthday') {
            $calendar = str($input['calendar_id'] ?? null, 32, 'Kalender', true);
            $this->calendar($area, $calendar);
        }
        return [$title, $data, $calendar, flag($input['archived'] ?? false, 'archived')];
    }

    public function insert(string $area, array $input, ?string $uid = null): array
    {
        $type = str($input['type'] ?? null, 12, 'Typ', true);
        [$title, $data, $calendar, $archived] = $this->normalized($area, $type, $input);
        if ($calendar !== null && $this->calendar($area, $calendar)['archived']) {
            throw new Problem(409, 'Der Kalender ist archiviert');
        }
        $id = id();
        $this->db->exec(
            'INSERT INTO entries (id,area_id,calendar_id,type,title,data,search_text,archived,created_at,updated_at,ical_uid)
             VALUES (?,?,?,?,?,?,?,?,?,?,?)',
            [$id, $area, $calendar, $type, $title, encode($data), $this->searchText($title, $data),
                (int)$archived, now(), now(), $calendar === null ? null : ($uid ?? $id . '@mocunotes')],
        );
        (new Attachments($this))->sync($area, $id, $type, $input);
        $this->audit('entry.create', $id);
        return $this->present($this->row($area, $id));
    }

    private function searchText(string $title, array $data): string
    {
        return mb_strtolower(implode("\n", [
            $title, $data['text'], ...$data['labels'], ...array_column($data['items'] ?? [], 'text'),
        ]));
    }

    public function createEntry(string $area, array $input, string $key): array
    {
        if (!preg_match('/^[a-zA-Z0-9._:-]{8,100}$/D', $key)) {
            throw new Problem(422, 'Idempotency-Key ist erforderlich');
        }
        return $this->db->write(function () use ($area, $input, $key): array {
            $this->active();
            $this->area($area, 'editor');
            $actor = $this->actor['token_id'] ?? $this->actor['id'];
            $digest = hash('sha256', encode($input));
            $request = $this->db->one('SELECT * FROM requests WHERE actor = ? AND area_id = ? AND request_key = ?', [$actor, $area, $key]);
            if ($request) {
                if (!hash_equals($request['digest'], $digest)) {
                    throw new Problem(409, 'Idempotency-Key wurde bereits für einen anderen Inhalt verwendet');
                }
                return $this->present($this->row($area, $request['entry_id']));
            }
            $entry = $this->insert($area, $input);
            $this->db->exec('INSERT INTO requests VALUES (?,?,?,?,?,?)', [$actor, $area, $key, $digest, $entry['id'], now()]);
            return $entry;
        });
    }

    public function updateEntry(string $area, string $entry, array $input, ?int $version): array
    {
        return $this->db->write(function () use ($area, $entry, $input, $version): array {
            $this->active();
            $this->area($area, 'editor');
            $old = $this->row($area, $entry);
            $this->matchVersion($old, $version);
            if (isset($input['type']) && $input['type'] !== $old['type']) {
                throw new Problem(422, 'Der Eintragstyp ist festgelegt');
            }
            $patch = $input['data'] ?? [];
            if (!is_array($patch)) {
                throw new Problem(422, 'Ungültiger Inhalt');
            }
            $oldData = decode($old['data']);
            $input['data'] = $old['type'] === 'note' ? NoteContent::patch($oldData, $patch) : array_replace($oldData, $patch);
            [$title, $data, $calendar, $archived] = $this->normalized($area, $old['type'], array_replace($old, [
                'archived' => (bool)$old['archived'],
            ], $input));
            if ($calendar !== $old['calendar_id'] && $calendar !== null
                && ($this->calendar($area, $calendar)['archived'] || $this->db->one(
                    'SELECT id FROM entries WHERE calendar_id = ? AND ical_uid = ?', [$calendar, $old['ical_uid']]
                ))) {
                throw new Problem(409, 'Der Zielkalender ist archiviert oder enthält bereits diesen Termin');
            }
            $this->db->exec(
                'UPDATE entries SET title = ?,data = ?,search_text = ?,calendar_id = ?,archived = ?,version = version + 1,updated_at = ? WHERE id = ?',
                [$title, encode($data), $this->searchText($title, $data), $calendar, (int)$archived, now(), $entry],
            );
            (new Attachments($this))->sync($area, $entry, $old['type'], $input);
            $this->audit('entry.update', $entry);
            return $this->present($this->row($area, $entry));
        });
    }
}
