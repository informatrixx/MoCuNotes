<?php
declare(strict_types=1);

namespace MoCuNotes;

use DateTimeImmutable;
use DateTimeZone;

final class Calendar
{
    public function __construct(private readonly Notes $notes)
    {
    }

    public function agenda(string $area, array $query): array
    {
        $this->notes->area($area);
        $from = new DateTimeImmutable(dateOnly($query['from'] ?? null), zone(env('MOCU_TIMEZONE', 'Europe/Vienna')));
        $to = new DateTimeImmutable(dateOnly($query['to'] ?? null), $from->getTimezone());
        if ($from >= $to || $from->diff($to)->days > 93) {
            throw new Problem(422, 'Die Agenda benötigt einen Zeitraum von 1 bis 93 Tagen');
        }
        $calendar = str($query['calendar_id'] ?? '', 32, 'Kalender');
        if ($calendar !== '') {
            $this->notes->calendar($area, $calendar);
        }
        $rows = $this->notes->db->all(
            "SELECT e.* FROM entries e LEFT JOIN calendars c ON c.id = e.calendar_id
             WHERE e.area_id = ? AND e.archived = 0 AND e.type IN ('task','event','birthday')
             AND (c.id IS NULL OR c.archived = 0) AND (? = '' OR e.calendar_id = ?)",
            [$area, $calendar, $calendar],
        );
        $items = [];
        $first = $from->format('Y-m-d');
        $last = $to->format('Y-m-d');
        foreach ($rows as $row) {
            $entry = $this->notes->present($row);
            $data = $entry['data'];
            if ($entry['type'] === 'birthday') {
                for ($year = (int)$from->format('Y'); $year <= (int)$to->format('Y'); $year++) {
                    if ($data['birth_year'] !== null && $year < $data['birth_year']) {
                        continue;
                    }
                    $monthDay = $data['month_day'];
                    if ($monthDay === '02-29' && !checkdate(2, 29, $year)) {
                        $monthDay = '02-28';
                    }
                    $date = sprintf('%04d-%s', $year, $monthDay);
                    if ($date >= $first && $date < $last) {
                        $items[] = ['start' => $date, 'end' => null, 'entry' => $entry];
                    }
                }
                continue;
            }
            if ($entry['type'] === 'task') {
                if ($data['due'] !== null && $data['due'] >= $first && $data['due'] < $last) {
                    $items[] = ['start' => $data['due'], 'end' => null, 'entry' => $entry];
                }
                continue;
            }
            $start = $data['start'];
            $end = $data['end'];
            if (!$data['all_day']) {
                $start = (new DateTimeImmutable($start))->setTimezone($from->getTimezone())->format('Y-m-d\TH:i:sP');
                $end = (new DateTimeImmutable($end))->setTimezone($from->getTimezone())->format('Y-m-d\TH:i:sP');
            }
            $overlaps = $data['all_day']
                ? $end > $first && $start < $last
                : new DateTimeImmutable($end) > $from && new DateTimeImmutable($start) < $to;
            if ($overlaps) {
                $items[] = ['start' => $start, 'end' => $end, 'entry' => $entry];
            }
        }
        usort($items, static fn(array $a, array $b) => [$a['start'], $a['entry']['id']] <=> [$b['start'], $b['entry']['id']]);
        return $items;
    }

    private static function escape(string $text): string
    {
        return str_replace(["\\", "\r\n", "\r", "\n", ';', ','], ["\\\\", "\\n", "\\n", "\\n", "\\;", "\\,"], $text);
    }

    private static function unescape(string $text): string
    {
        return preg_replace_callback('/\\\\([nN,;\\\\])/', static fn($match) => match (strtolower($match[1])) {
            'n' => "\n", default => $match[1],
        }, $text);
    }

    private static function fold(string $line): string
    {
        $chunks = [];
        $length = 75;
        while (strlen($line) > $length) {
            $chunk = mb_strcut($line, 0, $length, 'UTF-8');
            $chunks[] = $chunk;
            $line = substr($line, strlen($chunk));
            $length = 74;
        }
        return implode("\r\n ", [...$chunks, $line]);
    }

    public function export(string $area, string $calendar): string
    {
        $this->notes->area($area);
        $this->notes->calendar($area, $calendar);
        $lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//MoCuNotes//Kalender//DE', 'CALSCALE:GREGORIAN'];
        $rows = $this->notes->db->all(
            'SELECT * FROM entries WHERE area_id = ? AND calendar_id = ? AND archived = 0 ORDER BY id', [$area, $calendar]
        );
        foreach ($rows as $row) {
            $entry = $this->notes->present($row);
            $data = $entry['data'];
            array_push($lines, 'BEGIN:VEVENT', 'UID:' . self::escape($row['ical_uid']),
                'DTSTAMP:' . gmdate('Ymd\THis\Z', strtotime($row['updated_at'])),
                'SUMMARY:' . self::escape($row['title']), 'DESCRIPTION:' . self::escape($data['text']));
            if ($entry['type'] === 'birthday') {
                $day = str_replace('-', '', $data['month_day']);
                array_push($lines, 'DTSTART;VALUE=DATE:' . sprintf('%04d%s', $data['birth_year'] ?? 2000, $day),
                    'X-MOCUNOTES-BIRTHDAY:TRUE',
                    'RRULE:FREQ=YEARLY' . ($day === '0229' ? ';BYMONTH=2;BYMONTHDAY=-1' : ''));
                if ($data['birth_year'] !== null) {
                    $lines[] = 'X-MOCUNOTES-BIRTH-YEAR:' . $data['birth_year'];
                }
            } elseif ($data['all_day']) {
                array_push($lines, 'DTSTART;VALUE=DATE:' . str_replace('-', '', $data['start']),
                    'DTEND;VALUE=DATE:' . str_replace('-', '', $data['end']));
            } else {
                array_push($lines, 'DTSTART:' . gmdate('Ymd\THis\Z', strtotime($data['start'])),
                    'DTEND:' . gmdate('Ymd\THis\Z', strtotime($data['end'])),
                    'X-MOCUNOTES-TIMEZONE:' . $data['timezone']);
            }
            $lines[] = 'END:VEVENT';
        }
        $lines[] = 'END:VCALENDAR';
        return implode("\r\n", array_map(self::fold(...), $lines)) . "\r\n";
    }

    private function components(string $content): array
    {
        if (strlen($content) > 1024 * 1024 || !mb_check_encoding($content, 'UTF-8')) {
            throw new Problem(422, 'ICS muss UTF-8 sein und darf höchstens 1 MiB groß sein');
        }
        $content = preg_replace('/^\xEF\xBB\xBF/', '', $content);
        $content = preg_replace('/(?:\r\n|\n|\r)[ \t]/', '', $content);
        $stack = [];
        $events = [];
        $event = [];
        $foundCalendar = false;
        foreach (preg_split('/\r\n|\n|\r/', $content) as $line) {
            if ($line === '') {
                continue;
            }
            // The first colon outside quoted parameters separates the value.
            if (!preg_match('/^((?:[^":]|"[^"]*")*):(.*)$/D', $line, $match)) {
                throw new Problem(422, 'Ungültige ICS-Zeile');
            }
            $value = $match[2];
            [$key, $params] = array_pad(explode(';', $match[1], 2), 2, '');
            $key = strtoupper($key);
            if ($key === 'BEGIN') {
                $stack[] = strtoupper($value);
                $foundCalendar = $foundCalendar || $stack === ['VCALENDAR'];
                if (count($stack) > 8) {
                    throw new Problem(422, 'ICS-Komponenten sind zu tief verschachtelt');
                }
                if ($stack === ['VCALENDAR', 'VEVENT']) {
                    $event = [];
                }
                continue;
            }
            if ($key === 'END') {
                if ($stack === ['VCALENDAR', 'VEVENT'] && strtoupper($value) === 'VEVENT') {
                    $events[] = $event;
                    if (count($events) > 1000) {
                        throw new Problem(422, 'Maximal 1000 Termine pro Import');
                    }
                }
                if (array_pop($stack) !== strtoupper($value)) {
                    throw new Problem(422, 'Ungültige ICS-Komponenten');
                }
                continue;
            }
            if ($stack === ['VCALENDAR', 'VEVENT']) {
                $event[$key][] = [$value, $params];
            }
        }
        if (!$foundCalendar || $stack !== []) {
            throw new Problem(422, 'Ungültige ICS-Kalenderdatei');
        }
        return $events;
    }

    private function icsTime(array $field, DateTimeZone $default): array
    {
        [$value, $parameters] = $field;
        if (preg_match('/^(\d{4})(\d{2})(\d{2})$/D', $value, $parts)) {
            return [dateOnly($parts[1] . '-' . $parts[2] . '-' . $parts[3]), null];
        }
        if (!preg_match('/^\d{8}T\d{6}Z?$/D', $value)) {
            throw new Problem(422, 'Unbekanntes ICS-Zeitformat');
        }
        $utc = str_ends_with($value, 'Z');
        $timezone = $utc ? new DateTimeZone('UTC') : $default;
        if (!$utc && preg_match('/(?:^|;)TZID=(?:"([^"]+)"|([^;]+))/i', $parameters, $match)) {
            $timezone = zone($match[1] !== '' ? $match[1] : $match[2]);
        }
        $raw = $utc ? substr($value, 0, -1) : $value;
        $date = DateTimeImmutable::createFromFormat('!Ymd\THis', $raw, $timezone);
        if (!$date || $date->format('Ymd\THis') !== $raw) {
            throw new Problem(422, 'Ungültige lokale ICS-Zeit');
        }
        return [$date->setTimezone(new DateTimeZone('UTC'))->format('Y-m-d\TH:i:s\Z'), $timezone->getName()];
    }

    private function convert(array $event, string $calendar): array
    {
        $uid = str(self::unescape($event['UID'][0][0] ?? ''), 255, 'ICS UID', true);
        $title = trim(str(self::unescape($event['SUMMARY'][0][0] ?? 'Termin'), 200, 'Titel', true));
        $text = str(self::unescape($event['DESCRIPTION'][0][0] ?? ''), 40000, 'Text');
        if (!isset($event['DTSTART'][0]) || isset($event['RECURRENCE-ID']) || isset($event['EXDATE']) || isset($event['RDATE']) || isset($event['EXRULE'])) {
            throw new Problem(422, 'Terminserie oder Ausnahme außerhalb des Importumfangs');
        }
        [$start, $timezone] = $this->icsTime($event['DTSTART'][0], zone(env('MOCU_TIMEZONE', 'Europe/Vienna')));
        $rule = strtoupper($event['RRULE'][0][0] ?? '');
        $data = ['text' => $text];
        if ($rule !== '') {
            $monthDay = substr($start, 5);
            if ($timezone !== null || count($event['RRULE']) !== 1 || ($rule !== 'FREQ=YEARLY'
                && !($monthDay === '02-29' && $rule === 'FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=-1'))) {
                throw new Problem(422, 'Terminserie außerhalb des Importumfangs');
            }
            $birthYear = $event['X-MOCUNOTES-BIRTH-YEAR'][0][0] ?? null;
            if ($birthYear !== null && (!preg_match('/^\d{1,4}$/D', $birthYear) || (int)$birthYear > (int)gmdate('Y')
                || !checkdate((int)substr($monthDay, 0, 2), (int)substr($monthDay, 3), (int)$birthYear))) {
                throw new Problem(422, 'Ungültiges Geburtsjahr');
            }
            $data += ['month_day' => $monthDay, 'birth_year' => $birthYear === null ? null : (int)$birthYear];
            $type = 'birthday';
        } else {
            if (isset($event['DURATION'])) {
                throw new Problem(422, 'Bitte Termin mit explizitem Ende exportieren');
            }
            $endField = $event['DTEND'][0] ?? null;
            [$end, $endZone] = $endField === null
                ? [(new DateTimeImmutable($start))->modify($timezone === null ? '+1 day' : '+1 hour')->format($timezone === null ? 'Y-m-d' : 'Y-m-d\TH:i:s\Z'), $timezone]
                : $this->icsTime($endField, zone($timezone ?? env('MOCU_TIMEZONE', 'Europe/Vienna')));
            if (($timezone === null) !== ($endZone === null) || $start >= $end) {
                throw new Problem(422, 'Ungültiges Terminende');
            }
            if ($timezone !== null && isset($event['X-MOCUNOTES-TIMEZONE'][0][0])) {
                $timezone = zone($event['X-MOCUNOTES-TIMEZONE'][0][0])->getName();
            }
            $data += ['start' => $start, 'end' => $end, 'all_day' => $timezone === null, 'timezone' => $timezone];
            $type = 'event';
        }
        return [$uid, ['title' => $title, 'type' => $type, 'calendar_id' => $calendar, 'data' => $data]];
    }

    public function import(string $area, string $calendar, string $content, bool $commit): array
    {
        $this->notes->web();
        $events = $this->components($content);
        $work = function () use ($area, $calendar, $events, $commit): array {
            $this->notes->active();
            $this->notes->area($area, 'editor');
            if ($this->notes->calendar($area, $calendar)['archived']) {
                throw new Problem(409, 'Der Kalender ist archiviert');
            }
            $result = [];
            $seen = [];
            foreach ($events as $event) {
                try {
                    [$uid, $input] = $this->convert($event, $calendar);
                } catch (Problem $failure) {
                    $result[] = ['status' => 'skipped', 'title' => mb_substr(self::unescape($event['SUMMARY'][0][0] ?? 'Termin'), 0, 200),
                        'reason' => $failure->getMessage()];
                    continue;
                }
                $duplicate = isset($seen[$uid]) || $this->notes->db->one('SELECT id FROM entries WHERE calendar_id = ? AND ical_uid = ?', [$calendar, $uid]);
                $seen[$uid] = true;
                if (!$duplicate && $commit) {
                    $this->notes->insert($area, $input, $uid);
                }
                $result[] = ['status' => $duplicate ? 'duplicate' : ($commit ? 'imported' : 'new'), 'title' => $input['title']];
            }
            return $result;
        };
        return $commit ? $this->notes->db->write($work) : $work();
    }
}
