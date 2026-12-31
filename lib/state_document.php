<?php

declare(strict_types=1);

/** Validate containers used by workspace readers, allowing unknown metadata and legacy fields. */
function state_document_list(stdClass $document, string $field, bool $required = false): array
{
    if (!property_exists($document, $field) && !$required) return [];
    $items = $document->{$field} ?? null;
    if (!is_array($items)) throw new ApiException(422, 'invalid_state_document', 'Invalid workspace document shape.');
    foreach ($items as $item) {
        // Empty or list-shaped objects remain stdClass when decoded by StateStore.
        // Workspace readers require associative record arrays, not stdClass.
        if (!$item instanceof stdClass || array_is_list(get_object_vars($item))) {
            throw new ApiException(422, 'invalid_state_document', 'Invalid workspace document shape.');
        }
    }
    return $items;
}

/** Validate browser data before saving it, without transforming values or discarding metadata. */
function state_validate_document(string $key, string $raw): void
{
    $documentKeys = [
        'edi_focus_v1', 'daramd_periods_v1', 'daramd_v1', 'kanban_boards_v1', 'edi_goals_v1',
        'edi_goals_drafts_v1', 'edi_notes_v1', 'edi_notepad_v1', 'edi_todos_v1', 'edi_growth_v1',
    ];
    $backup = preg_match('/^legacy_backup_[0-9a-f]{32}$/D', $key) === 1;
    // Currency, locale, date, theme and active-period preferences are intentionally raw strings.
    // Budget defaults and date preferences have their own endpoint validation.
    if (!in_array($key, $documentKeys, true) && !$backup) return;
    try {
        $document = json_decode($raw, false, 64, JSON_THROW_ON_ERROR);
    } catch (JsonException) {
        throw new ApiException(422, 'invalid_state_document', 'Workspace document must be valid JSON.');
    }
    $invalid = static function (): never {
        throw new ApiException(422, 'invalid_state_document', 'Invalid workspace document shape.');
    };
    // Older server-written finance period maps may encode an empty PHP array as [].
    if ($key === 'daramd_periods_v1' && $document === []) return;
    if (!$document instanceof stdClass) $invalid();

    if ($backup) {
        // The archived legacy value is opaque: it may itself contain damaged JSON.
        if (!is_string($document->key ?? null) || !is_string($document->value ?? null)
            || !is_string($document->importedAt ?? null)) $invalid();
        return;
    }
    switch ($key) {
        case 'daramd_periods_v1':
        case 'daramd_v1':
            $ledgers = $key === 'daramd_v1' ? [$document] : get_object_vars($document);
            foreach ($ledgers as $ledger) {
                // Nested empty objects remain stdClass in the state reader, not ledger arrays.
                if (!$ledger instanceof stdClass || ($key === 'daramd_periods_v1' && array_is_list(get_object_vars($ledger)))) $invalid();
                foreach (['incomes', 'expenses', 'categories'] as $field) state_document_list($ledger, $field);
            }
            break;
        case 'kanban_boards_v1':
            foreach (state_document_list($document, 'boards', true) as $board) {
                foreach (state_document_list($board, 'columns', true) as $column) {
                    state_document_list($column, 'cards', true);
                }
            }
            break;
        case 'edi_goals_v1':
            foreach (state_document_list($document, 'goals', true) as $goal) {
                state_document_list($goal, 'tasks');
                state_document_list($goal, 'measures');
            }
            break;
        case 'edi_notes_v1':
            state_document_list($document, 'notes', true);
            foreach (['connections', 'images', 'strokes'] as $field) state_document_list($document, $field);
            if (property_exists($document, 'mind')) {
                if (!$document->mind instanceof stdClass) $invalid();
                state_document_list($document->mind, 'nodes');
            }
            break;
        case 'edi_notepad_v1':
            // Revision capture additionally checks unique note IDs and handles older stored bodies.
            require_once __DIR__ . '/notepad_rich.php';
            foreach (state_document_list($document, 'notes', true) as $note) {
                if (($note->format ?? null) === 'rich') notepad_validate_rich($note->body ?? null);
            }
            break;
        case 'edi_todos_v1':
            foreach (state_document_list($document, 'tasks', true) as $task) state_document_list($task, 'subtasks');
            state_document_list($document, 'lists');
            break;
        case 'edi_growth_v1':
            if (($document->version ?? null) !== 1) $invalid();
            state_document_list($document, 'plans', true);
            state_document_list($document, 'reviews', true);
            break;
        case 'edi_focus_v1':
            state_document_list($document, 'history');
            if (property_exists($document, 'lengths') && !$document->lengths instanceof stdClass) $invalid();
            break;
        case 'edi_goals_drafts_v1':
            foreach (get_object_vars($document) as $draft) {
                if (!$draft instanceof stdClass) $invalid();
            }
            break;
    }
}
