import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
const path = '../public_html/assets/third-party/xlsx-0.20.3.full.min.js';

test('vendored patched spreadsheet library has expected integrity and supports round-trip', () => {
    const bytes = readFileSync(new URL(path, import.meta.url));
    assert.equal(createHash('sha256').update(bytes).digest('hex'), 'cc015130aa8521e7f088f88898eba949ccdcbfb38df0bd129b44b7273c3a6f41');
    const xlsx = require(path);
    assert.equal(xlsx.version, '0.20.3');
    const book = xlsx.utils.book_new();
    xlsx.utils.book_append_sheet(book, xlsx.utils.aoa_to_sheet([['example', 42]]), 'Budget');
    const roundTrip = xlsx.read(xlsx.write(book, { type: 'buffer', bookType: 'xlsx' }), { type: 'buffer' });
    assert.deepEqual(xlsx.utils.sheet_to_json(roundTrip.Sheets.Budget, { header: 1 }), [['example', 42]]);
});
