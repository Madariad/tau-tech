'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const ExcelJS = require('exceljs');
const { parseDepartmentSheet } = require('../server/import/department');
const { parseIndividualSheet } = require('../server/import/teachers');
const { assignDedupKeys, resolveTeacher } = require('../server/import/service');

const SAMPLE_PATH = path.join(__dirname, '..', 'data', 'samples', 'Нагрузка_2025-2026.xlsx');

test('Sample workbook parsing matches expected totals and teachers', async () => {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(SAMPLE_PATH);

  const loadSheet = wb.worksheets.find((ws) => ws.name.includes('Общ') && !ws.name.includes('ФИО'));
  assert.ok(loadSheet, 'Общ.нагруз sheet found');

  const parsed = parseDepartmentSheet(loadSheet);
  assert.ok(parsed.rows.length >= 578 && parsed.rows.length <= 588, `Expected ~583 rows, got ${parsed.rows.length}`);

  let bachSum = 0;
  let gradSum = 0;
  for (const r of parsed.rows) {
    assert.ok(r.semester === 1 || r.semester === 2, 'Every row has semester 1 or 2');
    if (r.level === 'bachelor') bachSum += r.src_total;
    else gradSum += r.src_total;
  }

  assert.ok(Math.abs(bachSum - 15067.15) <= 1, `Bachelor sum ${bachSum} should be within ±1 of 15067.15`);
  assert.ok(Math.abs(gradSum - 1384.8) <= 1, `Master+doctoral sum ${gradSum} should be within ±1 of 1384.8`);
  assert.ok(
    parsed.warnings.some((w) => w.code === 'SHEET_SUBTOTAL_MISMATCH'),
    'Should flag row 637 subtotal discrepancy in protocol'
  );

  const indSheet = wb.worksheets.find((ws) => ws.name.includes('Инд'));
  assert.ok(indSheet, 'Инд.нагрузка sheet found');
  const teachers = parseIndividualSheet(indSheet);
  assert.ok(teachers.length >= 25 && teachers.length <= 27, `Expected 26 unique teachers, got ${teachers.length}`);
  assert.equal(teachers.some((t) => t.name_key.includes('вакансия')), false, 'No vacancy teacher created');

  const dzh = teachers.find((t) => t.full_name.includes('Джомартов'));
  assert.ok(dzh, 'Джомартов found');
  assert.equal(dzh.extra_rate, 0.5);

  const tok = teachers.filter((t) => t.full_name.includes('Токешева'));
  const kon = teachers.filter((t) => t.full_name.includes('Конев'));
  assert.equal(tok.length, 1, 'Токешева merged to 1');
  assert.equal(kon.length, 1, 'Конев merged to 1');

  // Verify etalon FIO resolution works for all non-vacancy names
  const fioSheet = wb.worksheets.find((ws) => ws.name.includes('ФИО'));
  const fioParsed = parseDepartmentSheet(fioSheet);
  let unresolved = 0;
  for (const r of fioParsed.rows) {
    if (!r.teacher_raw) continue;
    const res = resolveTeacher(r.teacher_raw, teachers);
    if (res.reason === 'not_found') unresolved++;
  }
  assert.equal(unresolved, 0, `Expected 0 unresolved FIO names, got ${unresolved}`);
});

test('11. Re-import produces identical dedup keys and preserves identical rows inside same file', () => {
  const rowA = {
    semester: 1,
    level: 'bachelor',
    discipline_key: 'базы данных',
    group_code: 'ИС-24-2',
    lang: 'RU',
    h_lecture: 30,
  };
  const run1 = assignDedupKeys([rowA, rowA]);
  const run2 = assignDedupKeys([rowA, rowA]);
  assert.equal(run1[0].dedup_key, run2[0].dedup_key);
  assert.equal(run1[1].dedup_key, run2[1].dedup_key);
  assert.notEqual(run1[0].dedup_key, run1[1].dedup_key);
});
