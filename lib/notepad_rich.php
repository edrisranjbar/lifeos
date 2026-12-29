<?php

declare(strict_types=1);

/** Validate the rich-text schema before any owner's or recipient's state write. No HTML is evaluated here. */
const NOTEPAD_RICH_MAX_BYTES = 750000;

function notepad_rich_invalid(): never
{
    throw new ApiException(422, 'invalid_rich_note', 'Invalid rich text document or unsupported content.');
}

function notepad_rich_fields(stdClass $record, array $allowed): void
{
    foreach (get_object_vars($record) as $key => $_) if (!in_array($key, $allowed, true)) notepad_rich_invalid();
}

function notepad_rich_text(mixed $value, int $maxLength): bool
{
    return is_string($value) && mb_strlen($value, 'UTF-8') <= $maxLength && !str_contains($value, "\0");
}

function notepad_rich_integer(mixed $value, int $max): bool
{
    return is_int($value) && $value >= 1 && $value <= $max;
}

function notepad_rich_image(stdClass $attrs, array &$budget): void
{
    notepad_rich_fields($attrs, ['src', 'alt', 'title', 'width', 'height']);
    $src = $attrs->src ?? null;
    if (!is_string($src) || strlen($src) > 350000 || !preg_match('~^data:image/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$~D', $src, $match)) notepad_rich_invalid();
    $bytes = base64_decode($match[2], true);
    if ($bytes === false || strlen($bytes) > 262144 || !hash_equals(base64_encode($bytes), $match[2])) notepad_rich_invalid();
    // Strict raster container signatures and endings; never allow SVG, remote URL, alternate MIME or appended payloads.
    $signature = match ($match[1]) {
        'png' => str_starts_with($bytes, "\x89PNG\r\n\x1a\n") && str_ends_with($bytes, "\0\0\0\0IEND\xae\x42\x60\x82"),
        'jpeg' => str_starts_with($bytes, "\xff\xd8\xff") && str_ends_with($bytes, "\xff\xd9"),
        'webp' => strlen($bytes) >= 12 && substr($bytes, 0, 4) === 'RIFF' && substr($bytes, 8, 4) === 'WEBP'
            && (unpack('V', substr($bytes, 4, 4))[1] + 8) === strlen($bytes),
    };
    $image = $signature ? @getimagesizefromstring($bytes) : false;
    if (!$image || ($image['mime'] ?? null) !== 'image/' . $match[1]
        || $image[0] < 1 || $image[1] < 1 || $image[0] > 1600 || $image[1] > 1600) notepad_rich_invalid();
    if (++$budget['images'] > 2 || ($budget['imageBytes'] += strlen($bytes)) > 524288) notepad_rich_invalid();
    foreach (['alt', 'title'] as $name) if (isset($attrs->$name) && !notepad_rich_text($attrs->$name, 500)) notepad_rich_invalid();
    foreach (['width', 'height'] as $name) if (isset($attrs->$name) && !notepad_rich_integer($attrs->$name, 1600)) notepad_rich_invalid();
}

function notepad_rich_marks(mixed $marks): void
{
    if (!is_array($marks) || count($marks) > 8) notepad_rich_invalid();
    $seen = [];
    foreach ($marks as $mark) {
        if (!$mark instanceof stdClass || !is_string($mark->type ?? null) || isset($seen[$mark->type])) notepad_rich_invalid();
        notepad_rich_fields($mark, ['type', 'attrs']);
        $seen[$mark->type] = true;
        $attrs = $mark->attrs ?? new stdClass();
        if (!$attrs instanceof stdClass) notepad_rich_invalid();
        switch ($mark->type) {
            case 'bold': case 'italic': case 'strike': case 'code': case 'underline':
                notepad_rich_fields($attrs, []);
                break;
            case 'link':
                notepad_rich_fields($attrs, ['href','target','rel','class','title']);
                $href = $attrs->href ?? null;
                if (!notepad_rich_text($href, 2048) || !preg_match('~^https?://~i', $href) || preg_match('/[\x00-\x20\x7f]/', $href)
                    || !filter_var($href, FILTER_VALIDATE_URL)) notepad_rich_invalid();
                if (isset($attrs->target) && $attrs->target !== '_blank') notepad_rich_invalid();
                if (isset($attrs->class) || (isset($attrs->title) && !notepad_rich_text($attrs->title, 500))) notepad_rich_invalid();
                $rel = $attrs->rel ?? '';
                if (!is_string($rel) || !preg_match('/^(?:(?:noopener|noreferrer|nofollow)(?: |$))*$/D', $rel)) notepad_rich_invalid();
                if (($attrs->target ?? null) === '_blank' && (!in_array('noopener', explode(' ', $rel), true) || !in_array('noreferrer', explode(' ', $rel), true))) notepad_rich_invalid();
                break;
            case 'textStyle':
                notepad_rich_fields($attrs, ['fontFamily','fontSize']);
                if (isset($attrs->fontFamily) && !in_array($attrs->fontFamily, ['Arial','Georgia','Times New Roman','Verdana','Courier New','Tahoma','Inter','Vazirmatn','system-ui'], true)) notepad_rich_invalid();
                if (isset($attrs->fontSize) && !in_array($attrs->fontSize, ['8pt','9pt','10pt','11pt','12pt','14pt','16pt','18pt','20pt','24pt','28pt','32pt','36pt','48pt','60pt','72pt'], true)) notepad_rich_invalid();
                break;
            default:
                notepad_rich_invalid();
        }
    }
}

function notepad_rich_node(mixed $node, int $depth, array &$budget, array $allowed): void
{
    if ($depth > 40 || ++$budget['nodes'] > 10000 || !$node instanceof stdClass || !is_string($node->type ?? null) || !in_array($node->type, $allowed, true)) notepad_rich_invalid();
    notepad_rich_fields($node, ['type','attrs','content','text','marks']);
    $attrs = $node->attrs ?? new stdClass();
    if (!$attrs instanceof stdClass) notepad_rich_invalid();
    $blocks = ['paragraph','heading','bulletList','orderedList','taskList','blockquote','codeBlock','horizontalRule','table','image'];
    $inlines = ['text','hardBreak'];
    $children = [];
    $required = false;
    switch ($node->type) {
        case 'doc':
            notepad_rich_fields($attrs, []); $children = $blocks; $required = true; break;
        case 'paragraph':
            notepad_rich_fields($attrs, []); $children = $inlines; break;
        case 'heading':
            notepad_rich_fields($attrs, ['level']);
            if (!notepad_rich_integer($attrs->level ?? 1, 6)) notepad_rich_invalid();
            $children = $inlines; break;
        case 'text':
            notepad_rich_fields($attrs, []);
            if (!notepad_rich_text($node->text ?? null, NOTEPAD_RICH_MAX_BYTES) || $node->text === '') notepad_rich_invalid();
            if (isset($node->marks)) notepad_rich_marks($node->marks);
            break;
        case 'hardBreak':
            notepad_rich_fields($attrs, []);
            if (isset($node->marks)) notepad_rich_marks($node->marks);
            break;
        case 'horizontalRule':
            notepad_rich_fields($attrs, []); break;
        case 'bulletList':
            notepad_rich_fields($attrs, []); $children = ['listItem']; $required = true; break;
        case 'orderedList':
            notepad_rich_fields($attrs, ['start','type']);
            if (!notepad_rich_integer($attrs->start ?? 1, 9999999) || (isset($attrs->type) && !in_array($attrs->type, ['1','a','A','i','I'], true))) notepad_rich_invalid();
            $children = ['listItem']; $required = true; break;
        case 'listItem':
            notepad_rich_fields($attrs, []); $children = $blocks; $required = true; break;
        case 'taskList':
            notepad_rich_fields($attrs, []); $children = ['taskItem']; $required = true; break;
        case 'taskItem':
            notepad_rich_fields($attrs, ['checked']);
            if (isset($attrs->checked) && !is_bool($attrs->checked)) notepad_rich_invalid();
            $children = $blocks; $required = true; break;
        case 'blockquote':
            notepad_rich_fields($attrs, []); $children = $blocks; $required = true; break;
        case 'codeBlock':
            notepad_rich_fields($attrs, ['language']);
            if (isset($attrs->language) && !notepad_rich_text($attrs->language, 50)) notepad_rich_invalid();
            $children = ['text']; break;
        case 'table':
            notepad_rich_fields($attrs, []); $children = ['tableRow']; $required = true;
            if (!is_array($node->content ?? null) || count($node->content) > 100) notepad_rich_invalid();
            break;
        case 'tableRow':
            notepad_rich_fields($attrs, []); $children = ['tableHeader','tableCell']; $required = true;
            if (!is_array($node->content ?? null) || count($node->content) > 100) notepad_rich_invalid();
            $columns = 0;
            foreach ($node->content as $cell) {
                $span = $cell->attrs->colspan ?? 1;
                if (!notepad_rich_integer($span, 100) || ($columns += $span) > 100) notepad_rich_invalid();
            }
            break;
        case 'tableHeader': case 'tableCell':
            notepad_rich_fields($attrs, ['colspan','rowspan','colwidth','align']);
            // Tiptap 3.35.3 adds a nullable alignment attribute to both table cells and headers.
            if (isset($attrs->align) && !in_array($attrs->align, ['left','center','right'], true)) notepad_rich_invalid();
            if (!notepad_rich_integer($attrs->colspan ?? 1, 100) || !notepad_rich_integer($attrs->rowspan ?? 1, 100)) notepad_rich_invalid();
            if (isset($attrs->colwidth)) {
                if (!is_array($attrs->colwidth) || count($attrs->colwidth) !== ($attrs->colspan ?? 1)) notepad_rich_invalid();
                foreach ($attrs->colwidth as $width) if (!notepad_rich_integer($width, 5000)) notepad_rich_invalid();
            }
            $children = $blocks; $required = true; break;
        case 'image':
            notepad_rich_image($attrs, $budget); break;
    }
    if ($node->type !== 'text' && property_exists($node, 'text')) notepad_rich_invalid();
    if (!in_array($node->type, ['text','hardBreak'], true) && isset($node->marks)) notepad_rich_invalid();
    if (isset($node->content)) {
        if (!is_array($node->content) || ($children === [] && $node->content !== [])) notepad_rich_invalid();
        foreach ($node->content as $child) {
            if ($node->type === 'codeBlock' && isset($child->marks)) notepad_rich_invalid();
            notepad_rich_node($child, $depth + 1, $budget, $children);
        }
    }
    if ($required && empty($node->content)) notepad_rich_invalid();
}

function notepad_validate_rich(mixed $body): void
{
    if (!is_string($body) || strlen($body) > NOTEPAD_RICH_MAX_BYTES) notepad_rich_invalid();
    try { $root = json_decode($body, false, 128, JSON_THROW_ON_ERROR); }
    catch (JsonException) { notepad_rich_invalid(); }
    $budget = ['nodes'=>0, 'images'=>0, 'imageBytes'=>0];
    notepad_rich_node($root, 0, $budget, ['doc']);
}
