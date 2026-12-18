<?php

declare(strict_types=1);

namespace LifeOS\Http\Controllers;

use ApiException;
use DateTimeImmutable;
use DateTimeZone;
use Illuminate\Http\Request;
use StateStore;
use Symfony\Component\HttpFoundation\Response;
use Throwable;

final class TimeLogsController extends BrowserEndpoint
{
    public const STATE_KEY = 'edi_time_logs_v1';

    private const CATEGORIES = [
        'work' => 'Work',
        'spirituality' => 'Religion & Spirituality',
        'health' => 'Health',
        'relationships' => 'Relationships & Family',
        'finance' => 'Finance',
        'self-growth' => 'Self Growth',
        'rest' => 'Fun & Rest',
    ];

    public function handle(Request $request): Response
    {
        require_once dirname(__DIR__, 4).'/lib/state_store.php';
        require_once dirname(__DIR__, 4).'/lib/date_preferences.php';

        try {
            $store = new StateStore($this->database->connection());
            $timezone = life_os_workspace_dates($store)['timezone'];

            if ($request->isMethod('GET')) {
                return $this->reply($this->snapshot($store->get(self::STATE_KEY, []), $timezone));
            }
            if (! $this->csrf($request)) {
                return $this->failure(403, 'invalid_csrf', 'Invalid request token.');
            }

            $body = $request->isMethod('DELETE') ? [] : $this->body($request);
            $result = $store->mutate([self::STATE_KEY => []], function (array &$documents) use ($request, $body, $timezone): array {
                $logs = &$documents[self::STATE_KEY];
                $now = new DateTimeImmutable('now', new DateTimeZone('UTC'));
                if ($request->isMethod('DELETE')) {
                    $index = array_search($request->route('entry'), array_column($logs, 'id'), true);
                    if ($index === false) {
                        throw new ApiException(404, 'not_found', 'Time log not found.');
                    }
                    array_splice($logs, $index, 1);
                } elseif ($request->isMethod('PATCH')) {
                    $this->edit($logs, (string) $request->route('entry'), $body, $now);
                } else {
                    $this->transition($logs, (string) $request->route('action'), $body, $now);
                }

                return $this->snapshot($logs, $timezone, $now);
            });

            return $this->reply($result);
        } catch (ApiException $error) {
            return $this->reply(['error' => $error->getMessage()], $error->status);
        } catch (Throwable $error) {
            error_log('LifeOS time logs: '.get_class($error));

            return $this->reply(['error' => 'Time logs are temporarily unavailable.'], 503);
        }
    }

    private function transition(array &$logs, string $action, array $body, DateTimeImmutable $now): void
    {
        api_fields($body, $action === 'stop' ? ['id'] : ['id', 'title', 'category', 'task_id']);
        $active = $this->active($logs);
        $expected = isset($body['id']) ? api_text($body['id'], 'id', 128, true) : null;
        if ($action === 'start' && $active !== null) {
            throw new ApiException(409, 'timer_running', 'A timer is already running.');
        }
        if ($action !== 'start' && ($active === null || ($expected !== null && $expected !== $active['id']))) {
            throw new ApiException(409, 'timer_changed', 'The running timer changed. Refresh and retry.');
        }

        $stamp = $now->format('Y-m-d\TH:i:s\Z');
        if ($active !== null) {
            foreach ($logs as &$row) {
                if ($row['id'] === $active['id']) {
                    $row['ended_at'] = $stamp;
                    break;
                }
            }
            unset($row);
        }
        if ($action !== 'stop') {
            $logs[] = $this->metadata($body) + [
                'id' => api_uuid(), 'title' => '', 'category' => null, 'task_id' => null,
                'started_at' => $stamp, 'ended_at' => null,
            ];
        }
    }

    private function metadata(array $body): array
    {
        $fields = [];
        if (array_key_exists('title', $body)) {
            $fields['title'] = $body['title'] === null ? '' : api_text($body['title'], 'title', 120);
        }
        if (array_key_exists('category', $body)) {
            $fields['category'] = $body['category'] === null || $body['category'] === '' ? null
                : api_enum($body['category'], 'category', array_keys(self::CATEGORIES));
        }
        if (array_key_exists('task_id', $body)) {
            $fields['task_id'] = $body['task_id'] === null || $body['task_id'] === '' ? null
                : api_text($body['task_id'], 'task_id', 128, true);
        }

        return $fields;
    }

    private function edit(array &$logs, string $id, array $body, DateTimeImmutable $now): void
    {
        api_fields($body, ['title', 'category', 'task_id', 'started_at', 'ended_at']);
        foreach ($logs as $index => $row) {
            if ($row['id'] !== $id) {
                continue;
            }

            $row = $this->metadata($body) + $row;
            foreach (['started_at', 'ended_at'] as $field) {
                if (array_key_exists($field, $body)) {
                    // A correction may end an open timer, but cannot reopen a closed one.
                    $row[$field] = $this->timestamp($body[$field], $field, $now);
                }
            }
            if (isset($row['ended_at']) && $row['ended_at'] < $row['started_at']) {
                throw new ApiException(422, 'validation_error', 'End time cannot precede start time.');
            }
            if (array_key_exists('started_at', $body) || array_key_exists('ended_at', $body)) {
                $end = $row['ended_at'] ?? $now->format('Y-m-d\TH:i:s\Z');
                foreach ($logs as $other) {
                    if ($other['id'] !== $id && $row['started_at'] < ($other['ended_at'] ?? $now->format('Y-m-d\TH:i:s\Z'))
                        && $other['started_at'] < $end) {
                        throw new ApiException(422, 'validation_error', 'This time overlaps another entry.');
                    }
                }
            }

            $logs[$index] = $row;
            return;
        }

        throw new ApiException(404, 'not_found', 'Time log not found.');
    }

    private function timestamp(mixed $value, string $field, DateTimeImmutable $now): string
    {
        if (!is_string($value) || !preg_match('/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/D', $value)) {
            throw new ApiException(422, 'validation_error', "$field must include date, time and timezone.");
        }
        try {
            $stamp = new DateTimeImmutable($value);
        } catch (\DateMalformedStringException) {
            throw new ApiException(422, 'validation_error', "$field must be a valid timestamp.");
        }
        $errors = DateTimeImmutable::getLastErrors();
        if ($errors !== false || $stamp->getTimestamp() > $now->getTimestamp()) {
            throw new ApiException(422, 'validation_error', "$field is invalid or in the future.");
        }

        return $stamp->setTimezone(new DateTimeZone('UTC'))->format('Y-m-d\TH:i:s\Z');
    }

    private function active(array $logs): ?array
    {
        foreach ($logs as $row) {
            if ($row['ended_at'] === null) {
                return $row;
            }
        }

        return null;
    }

    private function snapshot(array $logs, string $timezone, ?DateTimeImmutable $now = null): array
    {
        $zone = new DateTimeZone($timezone);
        $now ??= new DateTimeImmutable('now', $zone);
        $first = $now->setTimezone($zone)->setTime(0, 0)->modify('-6 days')->setTimezone(new DateTimeZone('UTC'))->format('Y-m-d\TH:i:s\Z');
        $entries = array_values(array_filter($logs, static fn (array $row): bool => $row['ended_at'] !== null && $row['ended_at'] > $first));
        usort($entries, static fn (array $a, array $b): int => strcmp($b['started_at'], $a['started_at']));
        $categories = [];
        foreach (self::CATEGORIES as $id => $label) {
            $categories[] = ['id' => $id, 'label' => $label];
        }

        return ['active' => $this->active($logs), 'entries' => $entries, 'categories' => $categories, 'timezone' => $timezone];
    }
}
