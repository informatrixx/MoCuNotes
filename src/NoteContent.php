<?php
declare(strict_types=1);

namespace MoCuNotes;

final class NoteContent
{
    private const COLORS = ['violet', 'blue', 'green', 'red'];
    private const MARKS = ['bold', 'italic', 'underline'];

    public static function rich(mixed $value): array
    {
        if (!is_array($value) || !array_is_list($value) || count($value) > 300) {
            throw new Problem(422, 'Maximal 300 Abschnitte pro Notiz');
        }
        $blocks = [];
        $paragraphs = [];
        $items = [];
        foreach ($value as $block) {
            if (!is_array($block) || !in_array($block['kind'] ?? '', ['text', 'check', 'bullet', 'number'], true)
                || !is_array($block['runs'] ?? null) || !array_is_list($block['runs']) || count($block['runs']) > 1000) {
                throw new Problem(422, 'Ungültiger Notizabschnitt');
            }
            $runs = [];
            $plain = '';
            foreach ($block['runs'] as $run) {
                if (!is_array($run)) {
                    throw new Problem(422, 'Ungültiger Textabschnitt');
                }
                $clean = ['text' => str($run['text'] ?? null, 40000, 'Textabschnitt')];
                foreach (self::MARKS as $mark) {
                    if (flag($run[$mark] ?? false, $mark)) {
                        $clean[$mark] = true;
                    }
                }
                if (isset($run['color'])) {
                    if (!in_array($run['color'], self::COLORS, true)) {
                        throw new Problem(422, 'Ungültige Textfarbe');
                    }
                    $clean['color'] = $run['color'];
                }
                if ($clean['text'] !== '') {
                    $runs[] = $clean;
                    $plain .= $clean['text'];
                }
                if (strlen($plain) > 160000) {
                    throw new Problem(422, 'Der Notizabschnitt ist zu lang');
                }
            }
            $clean = ['kind' => $block['kind'], 'runs' => $runs];
            if ($block['kind'] === 'check') {
                $done = flag($block['done'] ?? false, 'done');
                $items[] = ['text' => str($plain, 1000, 'Checklistenpunkt', true), 'done' => $done];
                $clean['done'] = $done;
            } else {
                $paragraphs[] = str($plain, 40000, 'Text');
            }
            $blocks[] = $clean;
        }
        if (count($items) > 100) {
            throw new Problem(422, 'Maximal 100 Checklistenpunkte sind möglich');
        }
        return [
            'blocks' => $blocks, 'text' => str(implode("\n", $paragraphs), 40000, 'Text'),
            'items' => $items, 'format' => $items === [] ? 'text' : 'checklist',
        ];
    }

    public static function legacy(array $fields): array
    {
        $format = $fields['format'] ?? 'text';
        if (!in_array($format, ['text', 'checklist'], true)) {
            throw new Problem(422, 'Ungültiges Notizformat');
        }
        $items = $format === 'checklist' ? ($fields['items'] ?? []) : [];
        if (!is_array($items) || !array_is_list($items) || count($items) > 100) {
            throw new Problem(422, 'Maximal 100 Checklistenpunkte sind möglich');
        }
        return [
            'format' => $format,
            'text' => str($fields['text'] ?? '', 40000, 'Text'),
            'items' => array_map(static function ($item): array {
                if (!is_array($item)) {
                    throw new Problem(422, 'Ungültiger Checklistenpunkt');
                }
                return ['text' => str($item['text'] ?? null, 1000, 'Checklistenpunkt', true),
                    'done' => flag($item['done'] ?? false, 'done')];
            }, $items),
        ];
    }

    public static function patch(array $old, array $patch): array
    {
        $merged = array_replace($old, $patch);
        if (!isset($old['blocks']) || array_key_exists('blocks', $patch)
            || !array_intersect(['text', 'items', 'format'], array_keys($patch))) {
            return $merged;
        }
        $legacy = self::legacy($merged);
        $text = $legacy['text'] === '' ? [] : array_map(
            static fn($line) => ['text' => $line],
            explode("\n", $legacy['text']),
        );
        $replacements = [
            'text' => $legacy['text'] === $old['text'] ? null : $text,
            'check' => $legacy['items'] === $old['items'] ? null : $legacy['items'],
        ];
        $offsets = ['text' => 0, 'check' => 0];
        $legacyKind = static fn(string $kind): string => $kind === 'check' ? 'check' : 'text';
        $remaining = array_count_values(array_map($legacyKind, array_column($old['blocks'], 'kind')));
        $blocks = [];
        foreach ($old['blocks'] as $block) {
            $kind = $legacyKind($block['kind']);
            $remaining[$kind]--;
            if ($replacements[$kind] === null) {
                $blocks[] = $block;
                continue;
            }
            // An unchanged multiline paragraph still occupies one block.
            $next = $replacements[$kind][$offsets[$kind]++] ?? null;
            if ($next !== null) {
                $plain = implode('', array_column($block['runs'], 'text'));
                if ($kind === 'text' && str_contains($plain, "\n")) {
                    $lines = explode("\n", $plain);
                    $candidate = implode("\n", array_column(
                        array_slice($replacements[$kind], $offsets[$kind] - 1, count($lines)),
                        'text',
                    ));
                    if ($candidate === $plain) {
                        $next['text'] = $candidate;
                        $offsets[$kind] += count($lines) - 1;
                    }
                }
                if ($plain !== $next['text']) {
                    $block['runs'] = [['text' => $next['text']]];
                }
                if ($kind === 'check') {
                    $block['done'] = $next['done'];
                }
                $blocks[] = $block;
            }
            if ($remaining[$kind] === 0) {
                self::append($blocks, $kind, array_slice($replacements[$kind], $offsets[$kind]));
            }
        }
        foreach ($replacements as $kind => $extra) {
            if ($extra !== null && !isset($remaining[$kind])) {
                self::append($blocks, $kind, $extra);
            }
        }
        $merged['blocks'] = $blocks;
        return $merged;
    }

    private static function append(array &$blocks, string $kind, array $entries): void
    {
        foreach ($entries as $entry) {
            $block = ['kind' => $kind, 'runs' => [['text' => $entry['text']]]];
            if ($kind === 'check') {
                $block['done'] = $entry['done'];
            }
            $blocks[] = $block;
        }
    }
}
