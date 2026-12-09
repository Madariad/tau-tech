'use strict';

const crypto = require('node:crypto');
const ExcelJS = require('exceljs');
const { q, tx, nowIso } = require('../db');
const { audit } = require('../audit');
const { getSettings } = require('../settings');
const { buildUnits } = require('../engine/sections');
const { HOUR_FIELDS, round2, nameKey, surnameKey, normGroup } = require('./xlsxUtil');
const { detectDepartmentSheet, parseDepartmentSheet } = require('./department');
const { parseTemplateSheet, FIELDS } = require('./template');
const { parseIndividualSheet } = require('./teachers');

const PREVIEW_TTL_MS = 30 * 60 * 1000;
const previewCache = new Map();

function cleanupCache() {
  const cutoff = Date.now() - PREVIEW_TTL_MS;
  for (const [k, v] of previewCache.entries()) {
    if (v.createdAt < cutoff) previewCache.delete(k);
  }
}

function makeContentKey(row) {
  const hoursPart = HOUR_FIELDS.map((f) => round2(row[f] || 0).toFixed(2)).join('|');
  return [
    row.semester,
    row.level,
    row.discipline_key,
    normGroup(row.group_code),
    row.lang,
    hoursPart,
  ].join('::');
}

function assignDedupKeys(rows) {
  const counts = new Map();
  return rows.map((row) => {
    const base = makeContentKey(row);
    const idx = counts.get(base) || 0;
    counts.set(base, idx + 1);
    const dedup_key = crypto.createHash('sha1').update(`${base}::${idx}`).digest('hex');
    return { ...row, content_key: base, occurrence: idx, dedup_key };
  });
}

function resolveTeacher(rawName, teachers) {
  if (!rawName) return { teacher: null, fuzzy: false, reason: 'empty' };
  const rawStr = String(rawName).trim();
  const key = nameKey(rawStr);
  if (!key || key.includes('вакансия')) {
    return { teacher: null, fuzzy: false, reason: 'vacancy' };
  }

  for (const t of teachers) {
    if ((t.name_key || nameKey(t.full_name)) === key) {
      return { teacher: t, fuzzy: false, reason: 'exact' };
    }
  }

  const sKey = surnameKey(rawStr);
  if (sKey) {
    const matches = teachers.filter((t) => surnameKey(t.full_name) === sKey);
    if (matches.length === 1) {
      return { teacher: matches[0], fuzzy: true, reason: 'surname' };
    }
  }

  return { teacher: null, fuzzy: false, reason: 'not_found' };
}

function pickSheet(wb, mode, requestedSheet) {
  const names = wb.worksheets.map((ws) => ws.name);
  if (requestedSheet && names.includes(requestedSheet)) {
    return wb.getWorksheet(requestedSheet);
  }
  if (mode === 'teachers') {
    return wb.worksheets.find((ws) => ws.name.includes('Инд')) || wb.worksheets[0];
  }
  if (mode === 'etalon') {
    return wb.worksheets.find((ws) => ws.name.includes('ФИО')) || wb.worksheets[0];
  }
  return (
    wb.worksheets.find((ws) => ws.name.includes('Общ') && !ws.name.includes('ФИО')) ||
    wb.worksheets[0]
  );
}

function parseWorksheetForMode(ws, mode, customMapping = null) {
  if (mode === 'teachers') {
    const teachers = parseIndividualSheet(ws);
    return {
      format: 'teachers',
      teachers,
      rows: [],
      protocol: [],
      errors: [],
      warnings: [],
      skipped: 0,
      mapping: null,
      fields: [],
      totalsBySemesterLevel: null,
    };
  }

  if (detectDepartmentSheet(ws)) {
    const parsed = parseDepartmentSheet(ws);
    const rows = assignDedupKeys(parsed.rows);
    return {
      format: mode === 'etalon' || parsed.hasFio ? 'etalon' : 'department',
      ...parsed,
      rows,
      mapping: null,
      fields: [],
    };
  }

  const parsed = parseTemplateSheet(ws, customMapping);
  const rows = assignDedupKeys(parsed.rows);
  return {
    format: 'template',
    ...parsed,
    rows,
  };
}

async function previewImport({ buffer, filename, mode = 'load', sheet = null, mapping = null, yearId = 1 }) {
  cleanupCache();
  const sha = crypto.createHash('sha1').update(buffer).digest('hex');
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);

  const sheets = wb.worksheets.map((ws) => ws.name);
  const ws = pickSheet(wb, mode, sheet);
  if (!ws) {
    throw Object.assign(new Error('Лист Excel не найден'), { status: 400, code: 'SHEET_NOT_FOUND' });
  }

  const parsed = parseWorksheetForMode(ws, mode, mapping);
  const token = crypto.randomBytes(16).toString('hex');

  let duplicatesInDb = 0;
  const dupContentCounts = new Map();
  if (parsed.rows.length > 0) {
    const existingKeys = new Set(
      q('SELECT dedup_key FROM load_rows WHERE year_id = ?', [yearId]).all().map((r) => r.dedup_key)
    );
    for (const r of parsed.rows) {
      if (r.occurrence > 0) {
        parsed.protocol.push({
          row: r.src_row,
          severity: 'warning',
          code: 'DUPLICATE_IN_FILE',
          message: `Строка ${r.src_row}: повторяющаяся запись (${r.discipline}, ${r.group_code || 'без группы'})`,
        });
      }
      if (existingKeys.has(r.dedup_key)) {
        duplicatesInDb++;
      }
      dupContentCounts.set(r.content_key, (dupContentCounts.get(r.content_key) || 0) + 1);
    }
  }

  const warnings = parsed.protocol.filter((p) => p.severity === 'warning');
  const errors = parsed.protocol.filter((p) => p.severity === 'error');

  previewCache.set(token, {
    createdAt: Date.now(),
    filename: filename || 'import.xlsx',
    sha,
    sheet: ws.name,
    mode,
    parsed,
  });

  const sample = parsed.format === 'teachers'
    ? parsed.teachers.slice(0, 50)
    : parsed.rows.slice(0, 50);

  return {
    token,
    sheets,
    sheet: ws.name,
    format: parsed.format,
    mapping: parsed.mapping,
    headers: parsed.headers || null,
    fields: parsed.fields || FIELDS,
    sample,
    counts: {
      total: parsed.format === 'teachers' ? parsed.teachers.length : parsed.rows.length,
      ok: parsed.format === 'teachers' ? parsed.teachers.length : parsed.rows.length - duplicatesInDb,
      skipped: parsed.skipped,
      duplicatesInDb,
      warnings: warnings.length,
      errors: errors.length,
    },
    totalsBySemesterLevel: parsed.totalsBySemesterLevel,
    protocol: parsed.protocol.slice(0, 300),
  };
}

function ensureDiscipline(name, discKey) {
  const existing = q('SELECT * FROM disciplines WHERE name_key = ?', [discKey]).get();
  if (existing) return existing;
  const generic = discKey.includes('офисн') ? 1 : 0;
  const info = q(
    'INSERT INTO disciplines(name, name_key, code, area, generic) VALUES (?, ?, ?, ?, ?)',
    [name, discKey, '', '', generic]
  ).run();
  return q('SELECT * FROM disciplines WHERE id = ?', [Number(info.lastInsertRowid)]).get();
}

function commitTeachersData(teachers, { yearId, filename, sha, sheet, userId, protocol = [] }) {
  return tx(() => {
    let inserted = 0;
    let updated = 0;
    for (const t of teachers) {
      const existing = q('SELECT * FROM teachers WHERE name_key = ?', [t.name_key]).get();
      const langs = JSON.stringify(t.languages || ['RU']);
      const levels = JSON.stringify(t.levels || ['bachelor']);
      if (existing) {
        q(
          `UPDATE teachers SET
            position = CASE WHEN position = '' OR position = 'Преподаватель' THEN ? ELSE position END,
            extra_rate = CASE WHEN ? > extra_rate THEN ? ELSE extra_rate END,
            languages = ?,
            levels = ?
          WHERE id = ?`,
          [t.position, t.extra_rate, t.extra_rate, langs, levels, existing.id]
        ).run();
        updated++;
      } else {
        q(
          `INSERT INTO teachers(
            full_name, name_key, position, degree, title, staff_status,
            rate, extra_rate, is_head, languages, levels, needs_review
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            t.full_name, t.name_key, t.position, t.degree || '', t.title || '',
            t.staff_status || 'штатный', t.rate ?? 1.0, t.extra_rate ?? 0, t.is_head ?? 0,
            langs, levels, t.needs_review ?? 0,
          ]
        ).run();
        inserted++;
      }
    }
    const impInfo = q(
      `INSERT INTO imports(year_id, file_name, file_sha, sheet, format, user_id, created_at, rows_total, rows_ok, rows_dup, rows_skipped, protocol)
       VALUES (?, ?, ?, ?, 'teachers', ?, ?, ?, ?, ?, 0, ?)`,
      [yearId, filename, sha, sheet, userId ?? null, nowIso(), teachers.length, inserted + updated, updated, JSON.stringify(protocol)]
    ).run();
    audit(userId, 'import_teachers', 'imports', { import_id: Number(impInfo.lastInsertRowid), inserted, updated });
    return { importId: Number(impInfo.lastInsertRowid), inserted, updated, total: teachers.length };
  });
}

function commitLoadData(parsed, { yearId, filename, sha, sheet, userId }) {
  return tx(() => {
    const impInfo = q(
      `INSERT INTO imports(year_id, file_name, file_sha, sheet, format, user_id, created_at, rows_total, rows_ok, rows_dup, rows_skipped, protocol)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?)`,
      [
        yearId, filename, sha, sheet,
        parsed.format === 'template' ? 'template' : 'department',
        userId ?? null, nowIso(), parsed.rows.length, parsed.skipped || 0, JSON.stringify(parsed.protocol || []),
      ]
    ).run();
    const importId = Number(impInfo.lastInsertRowid);

    const existingKeys = new Set(
      q('SELECT dedup_key FROM load_rows WHERE year_id = ?', [yearId]).all().map((r) => r.dedup_key)
    );

    const insertedRows = [];
    let dupCount = 0;

    for (const r of parsed.rows) {
      if (existingKeys.has(r.dedup_key)) {
        dupCount++;
        continue;
      }
      const disc = ensureDiscipline(r.discipline, r.discipline_key);
      const res = q(
        `INSERT INTO load_rows(
          year_id, import_id, src_row, semester, level, form, lang, lang_required,
          program, department, discipline_id, code, course, credits, group_code, students, is_uv, stream, note,
          h_lecture, h_practice, h_studio, h_lab, h_office, h_exam, h_prereq, h_written,
          h_coursework, h_practice_lead, h_diploma, h_review, h_master, h_doctoral, h_commission,
          h_total, src_total, dedup_key
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          yearId, importId, r.src_row, r.semester, r.level, r.form || 'очная', r.lang, r.lang_required || null,
          r.program || '', r.department || 'Ақпараттық технологиялар', disc.id, r.code || '', r.course ?? null, r.credits ?? null,
          r.group_code || '', r.students || 0, r.is_uv || 0, r.stream || '', r.note || '',
          r.h_lecture || 0, r.h_practice || 0, r.h_studio || 0, r.h_lab || 0, r.h_office || 0,
          r.h_exam || 0, r.h_prereq || 0, r.h_written || 0, r.h_coursework || 0, r.h_practice_lead || 0,
          r.h_diploma || 0, r.h_review || 0, r.h_master || 0, r.h_doctoral || 0, r.h_commission || 0,
          r.h_total || 0, r.src_total || 0, r.dedup_key,
        ]
      ).run();
      existingKeys.add(r.dedup_key);
      insertedRows.push({ ...r, id: Number(res.lastInsertRowid), discipline_id: disc.id });
    }

    q('UPDATE imports SET rows_ok = ?, rows_dup = ? WHERE id = ?', [insertedRows.length, dupCount, importId]).run();

    // Add unassigned rows to editable working variants of this year
    if (insertedRows.length > 0) {
      const settings = getSettings();
      const variants = q(
        `SELECT * FROM variants WHERE year_id = ? AND kind = 'working' AND status IN ('draft','imported','conflicts','returned')`,
        [yearId]
      ).all();
      const now = nowIso();
      for (const v of variants) {
        const allLoadRows = q(
          `SELECT lr.*, d.name AS discipline_name, d.area AS discipline_area, d.generic
           FROM load_rows lr JOIN disciplines d ON d.id = lr.discipline_id
           WHERE lr.year_id = ?`,
          [yearId]
        ).all();
        const existingAssigns = q('SELECT * FROM assignments WHERE variant_id = ?', [v.id]).all();
        const existingByRowPart = new Map();
        for (const a of existingAssigns) existingByRowPart.set(`${a.load_row_id}:${a.part}`, a);

        // Build units for newly inserted rows (or rebuild sections if variant has no manual locks)
        const { units } = buildUnits(insertedRows, settings, existingByRowPart);
        for (const u of units) {
          for (const rowId of u.row_ids) {
            q(
              `INSERT OR IGNORE INTO assignments(variant_id, load_row_id, part, unit_key, teacher_id, locked, source, updated_by, updated_at)
               VALUES (?, ?, ?, ?, NULL, 0, 'auto', ?, ?)`,
              [v.id, rowId, u.part, `R${rowId}:${u.part}`, userId ?? null, now]
            ).run();
          }
        }
        if (v.status === 'draft' && existingAssigns.length === 0) {
          q("UPDATE variants SET status = 'imported' WHERE id = ?", [v.id]).run();
        }
      }
    }

    audit(userId, 'import_load', 'imports', { import_id: importId, inserted: insertedRows.length, dupCount });
    return { importId, inserted: insertedRows.length, duplicates: dupCount, skipped: parsed.skipped || 0 };
  });
}

function commitEtalonData(parsed, { yearId, filename, sha, sheet, userId }) {
  return tx(() => {
    const teachers = q('SELECT * FROM teachers').all();
    const loadRows = q(
      `SELECT lr.*, d.name_key AS discipline_key
       FROM load_rows lr JOIN disciplines d ON d.id = lr.discipline_id
       WHERE lr.year_id = ?`,
      [yearId]
    ).all();

    // Group DB load rows by content_key
    const dbByContent = new Map();
    for (const lr of loadRows) {
      const ck = makeContentKey(lr);
      if (!dbByContent.has(ck)) dbByContent.set(ck, []);
      dbByContent.get(ck).push(lr);
    }

    // Remove previous etalon variant if exists
    const prev = q("SELECT id FROM variants WHERE year_id = ? AND kind = 'etalon'", [yearId]).all();
    for (const p of prev) {
      q('DELETE FROM variants WHERE id = ?', [p.id]).run();
    }

    const now = nowIso();
    const vInfo = q(
      `INSERT INTO variants(year_id, name, status, kind, created_by, created_at, version)
       VALUES (?, 'Ручное распределение (эталон)', 'archived', 'etalon', ?, ?, 1)`,
      [yearId, userId ?? null, now]
    ).run();
    const variantId = Number(vInfo.lastInsertRowid);

    const extraProtocol = [...(parsed.protocol || [])];
    const usedRowIds = new Set();
    let matched = 0;
    let unmatched = 0;
    const teacherLangs = new Map();
    const teacherLevels = new Map();
    const compAgg = new Map();

    // First match each parsed row to DB load_row
    const rowTeacherMap = new Map();
    for (const r of parsed.rows) {
      const ck = r.content_key;
      const candidates = dbByContent.get(ck) || [];
      let dbRow = candidates.find((c) => !usedRowIds.has(c.id));
      if (!dbRow) {
        // Fallback: match without exact hours (same semester, discipline, group, lang)
        const loose = loadRows.find(
          (lr) =>
            !usedRowIds.has(lr.id) &&
            lr.semester === r.semester &&
            lr.discipline_key === r.discipline_key &&
            normGroup(lr.group_code) === normGroup(r.group_code) &&
            lr.lang === r.lang
        );
        dbRow = loose || null;
      }
      if (!dbRow) {
        unmatched++;
        continue;
      }
      usedRowIds.add(dbRow.id);
      matched++;

      const resT = resolveTeacher(r.teacher_raw, teachers);
      if (resT.reason === 'not_found') {
        extraProtocol.push({
          row: r.src_row,
          severity: 'warning',
          code: 'TEACHER_NOT_FOUND',
          message: `Строка ${r.src_row}: преподаватель «${r.teacher_raw}» не найден в справочнике`,
        });
      } else if (resT.fuzzy) {
        extraProtocol.push({
          row: r.src_row,
          severity: 'info',
          code: 'TEACHER_FUZZY_MATCH',
          message: `Строка ${r.src_row}: «${r.teacher_raw}» сопоставлен с «${resT.teacher.full_name}»`,
        });
      }

      const tid = resT.teacher ? resT.teacher.id : null;
      rowTeacherMap.set(dbRow.id, tid);

      if (tid) {
        if (!teacherLangs.has(tid)) teacherLangs.set(tid, new Set());
        if (dbRow.lang) teacherLangs.get(tid).add(dbRow.lang);
        if (dbRow.lang_required) teacherLangs.get(tid).add(dbRow.lang_required);

        if (!teacherLevels.has(tid)) teacherLevels.set(tid, new Set());
        teacherLevels.get(tid).add(dbRow.level);

        const cKey = `${tid}:${dbRow.discipline_id}`;
        if (!compAgg.has(cKey)) {
          compAgg.set(cKey, {
            teacher_id: tid,
            discipline_id: dbRow.discipline_id,
            hasLecture: false,
            level_master: 0,
            level_doctoral: 0,
          });
        }
        const agg = compAgg.get(cKey);
        if (Number(dbRow.h_lecture || 0) > 0) agg.hasLecture = true;
        if (dbRow.level === 'master') agg.level_master = 1;
        if (dbRow.level === 'doctoral') agg.level_doctoral = 1;
      }
    }

    // Create assignment rows for all loadRows in the year
    for (const lr of loadRows) {
      const tid = rowTeacherMap.get(lr.id) ?? null;
      if (Number(lr.h_lecture || 0) > 0) {
        q(
          `INSERT INTO assignments(variant_id, load_row_id, part, unit_key, teacher_id, locked, source, updated_by, updated_at)
           VALUES (?, ?, 'L', ?, ?, 0, 'etalon', ?, ?)`,
          [variantId, lr.id, `R${lr.id}:L`, tid, userId ?? null, now]
        ).run();
      }
      const hP = round2(Number(lr.h_total || 0) - Number(lr.h_lecture || 0));
      if (hP > 0) {
        q(
          `INSERT INTO assignments(variant_id, load_row_id, part, unit_key, teacher_id, locked, source, updated_by, updated_at)
           VALUES (?, ?, 'P', ?, ?, 0, 'etalon', ?, ?)`,
          [variantId, lr.id, `R${lr.id}:P`, tid, userId ?? null, now]
        ).run();
      }
    }

    // Bootstrap competence & teacher languages/levels from etalon
    for (const agg of compAgg.values()) {
      const lecStatus = agg.hasLecture ? 'priority' : 'unknown';
      q(
        `INSERT INTO competence(teacher_id, discipline_id, lecture, practice, lab, other, level_master, level_doctoral, priority, experience_years, taught_before)
         VALUES (?, ?, ?, 'allowed', 'allowed', 'allowed', ?, ?, 'high', 1, 1)
         ON CONFLICT(teacher_id, discipline_id) DO UPDATE SET
           lecture = CASE WHEN excluded.lecture = 'priority' THEN 'priority' ELSE competence.lecture END,
           practice = CASE WHEN competence.practice = 'unknown' THEN 'allowed' ELSE competence.practice END,
           lab = CASE WHEN competence.lab = 'unknown' THEN 'allowed' ELSE competence.lab END,
           other = CASE WHEN competence.other = 'unknown' THEN 'allowed' ELSE competence.other END,
           level_master = MAX(competence.level_master, excluded.level_master),
           level_doctoral = MAX(competence.level_doctoral, excluded.level_doctoral),
           priority = 'high',
           experience_years = MAX(competence.experience_years, 1),
           taught_before = 1`,
        [agg.teacher_id, agg.discipline_id, lecStatus, agg.level_master, agg.level_doctoral]
      ).run();
    }

    for (const t of teachers) {
      let existingLangs = [];
      let existingLevels = [];
      try { existingLangs = JSON.parse(t.languages || '[]'); } catch (_) {}
      try { existingLevels = JSON.parse(t.levels || '[]'); } catch (_) {}
      const lSet = new Set(existingLangs);
      const lvSet = new Set(existingLevels);
      const addL = teacherLangs.get(t.id);
      if (addL) for (const x of addL) lSet.add(x);
      const addLv = teacherLevels.get(t.id);
      if (addLv) for (const x of addLv) lvSet.add(x);
      if (lSet.size === 0) lSet.add('RU');
      if (lvSet.size === 0) lvSet.add('bachelor');
      q('UPDATE teachers SET languages = ?, levels = ? WHERE id = ?', [
        JSON.stringify([...lSet]),
        JSON.stringify([...lvSet]),
        t.id,
      ]).run();
    }

    const impInfo = q(
      `INSERT INTO imports(year_id, file_name, file_sha, sheet, format, user_id, created_at, rows_total, rows_ok, rows_dup, rows_skipped, protocol)
       VALUES (?, ?, ?, ?, 'etalon', ?, ?, ?, ?, 0, ?, ?)`,
      [yearId, filename, sha, sheet, userId ?? null, now, parsed.rows.length, matched, unmatched, JSON.stringify(extraProtocol)]
    ).run();

    audit(userId, 'import_etalon', 'variants', { variant_id: variantId, matched, unmatched });
    return { importId: Number(impInfo.lastInsertRowid), variantId, matched, unmatched, competenceCount: compAgg.size };
  });
}

function commitImport({ token, yearId, userId }) {
  const entry = previewCache.get(token);
  if (!entry) {
    throw Object.assign(new Error('Сессия предпросмотра истекла или не найдена'), { status: 400, code: 'PREVIEW_EXPIRED' });
  }
  const { filename, sha, sheet, mode, parsed } = entry;

  let result;
  if (mode === 'teachers' || parsed.format === 'teachers') {
    result = commitTeachersData(parsed.teachers, { yearId, filename, sha, sheet, userId, protocol: parsed.protocol });
  } else if (mode === 'etalon' || parsed.format === 'etalon') {
    result = commitEtalonData(parsed, { yearId, filename, sha, sheet, userId });
  } else {
    result = commitLoadData(parsed, { yearId, filename, sha, sheet, userId });
  }
  previewCache.delete(token);
  return result;
}

module.exports = {
  makeContentKey,
  assignDedupKeys,
  resolveTeacher,
  pickSheet,
  parseWorksheetForMode,
  previewImport,
  commitImport,
  commitTeachersData,
  commitLoadData,
  commitEtalonData,
};
