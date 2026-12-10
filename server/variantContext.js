'use strict';

const { q, tx, nowIso } = require('./db');
const { audit } = require('./audit');
const { getSettings } = require('./settings');
const { computeNorm, round2 } = require('./norms');
const { buildUnits, sumP, classifyPKind } = require('./engine/sections');
const { allocate } = require('./engine/allocate');
const { runControls } = require('./engine/controls');

const EDITABLE_STATUSES = new Set(['draft', 'imported', 'conflicts', 'returned']);

function loadVariantBase(variantId) {
  const variant = q('SELECT * FROM variants WHERE id = ?', [variantId]).get();
  if (!variant) {
    throw Object.assign(new Error('Вариант распределения не найден'), { status: 404, code: 'VARIANT_NOT_FOUND' });
  }
  const settings = getSettings();
  const loadRows = q(
    `SELECT lr.*, d.name AS discipline_name, d.area AS discipline_area, d.generic
     FROM load_rows lr
     JOIN disciplines d ON d.id = lr.discipline_id
     WHERE lr.year_id = ?
     ORDER BY lr.semester, lr.level, lr.lang, lr.src_row, lr.id`,
    [variant.year_id]
  ).all();
  const teachers = q('SELECT * FROM teachers ORDER BY full_name').all();
  const competence = q('SELECT * FROM competence').all();
  const assignments = q('SELECT * FROM assignments WHERE variant_id = ?', [variantId]).all();
  const sections = q('SELECT * FROM sections WHERE variant_id = ?', [variantId]).all();

  return { variant, settings, loadRows, teachers, competence, assignments, sections };
}

function buildStoredUnits(base) {
  const { loadRows, assignments, sections, settings } = base;
  const maxSectionSize = Number(settings.maxSectionSize ?? 36);
  const rowMap = new Map(loadRows.map((r) => [r.id, r]));
  const sectionMap = new Map(sections.map((s) => [s.id, s]));

  const assignByRowPart = new Map();
  const sectionGroups = new Map();
  for (const a of assignments) {
    assignByRowPart.set(`${a.load_row_id}:${a.part}`, a);
    if (String(a.unit_key).startsWith('S')) {
      if (!sectionGroups.has(a.unit_key)) sectionGroups.set(a.unit_key, []);
      sectionGroups.get(a.unit_key).push(a);
    }
  }

  const units = [];
  const emittedSections = new Set();

  for (const row of loadRows) {
    const hasGradSupervision = Number(row.h_master || 0) > 0 || Number(row.h_doctoral || 0) > 0;

    const hLec = round2(Number(row.h_lecture || 0));
    if (hLec > 0) {
      const aL = assignByRowPart.get(`${row.id}:L`);
      units.push({
        unit_key: aL?.unit_key || `R${row.id}:L`,
        part: 'L',
        kind: 'lecture',
        is_section: false,
        section_id: null,
        row_ids: [row.id],
        load_row_id: row.id,
        discipline_id: row.discipline_id,
        discipline_name: row.discipline_name,
        area: row.discipline_area || '',
        generic: Boolean(row.generic),
        semester: Number(row.semester),
        level: row.level,
        lang: row.lang,
        lang_required: row.lang_required || null,
        course: row.course,
        program: row.program,
        group_code: row.group_code,
        students: Number(row.students || 0),
        is_uv: Boolean(row.is_uv),
        hours: hLec,
        has_master_doctoral_supervision: hasGradSupervision,
        oversize: false,
        teacher_id: aL?.teacher_id ?? null,
        locked: Boolean(aL?.locked),
        source: aL?.source || 'auto',
        score: aL?.score ?? null,
        explanation: aL?.explanation ? safeJsonParse(aL.explanation, null) : null,
        warning: aL?.warning || null,
        comment: aL?.comment || null,
        updated_at: aL?.updated_at || null,
      });
    }

    const hP = sumP(row);
    if (hP > 0) {
      const aP = assignByRowPart.get(`${row.id}:P`);
      const uKey = aP?.unit_key || `R${row.id}:P`;
      if (uKey.startsWith('S')) {
        if (emittedSections.has(uKey)) continue;
        emittedSections.add(uKey);
        const members = (sectionGroups.get(uKey) || []).map((m) => ({
          assign: m,
          row: rowMap.get(m.load_row_id),
        })).filter((m) => m.row);
        const secId = Number(uKey.slice(1));
        const secMeta = sectionMap.get(secId);
        const firstRow = members[0]?.row || row;
        const firstAssign = members[0]?.assign || aP;
        const totalHours = round2(members.reduce((s, m) => s + sumP(m.row), 0));
        const totalStudents = members.reduce((s, m) => s + Number(m.row.students || 0), 0);
        const kind = classifyPKind(firstRow);
        const label = secMeta?.label || [...new Set(members.map((m) => m.row.group_code).filter(Boolean))].join(' + ');

        units.push({
          unit_key: uKey,
          part: 'P',
          kind,
          is_section: true,
          section_id: secId,
          row_ids: members.map((m) => m.row.id),
          load_row_id: firstRow.id,
          discipline_id: firstRow.discipline_id,
          discipline_name: firstRow.discipline_name,
          area: firstRow.discipline_area || '',
          generic: Boolean(firstRow.generic),
          semester: Number(firstRow.semester),
          level: firstRow.level,
          lang: firstRow.lang,
          lang_required: members.find((m) => m.row.lang_required)?.row.lang_required || null,
          course: firstRow.course,
          program: [...new Set(members.map((m) => m.row.program).filter(Boolean))].join(', '),
          group_code: label,
          students: totalStudents,
          is_uv: members.some((m) => Boolean(m.row.is_uv)),
          hours: totalHours,
          has_master_doctoral_supervision: members.some((m) => Number(m.row.h_master || 0) > 0 || Number(m.row.h_doctoral || 0) > 0),
          oversize: (kind === 'practice' || kind === 'lab') && totalStudents > maxSectionSize,
          teacher_id: firstAssign?.teacher_id ?? null,
          locked: members.some((m) => Boolean(m.assign.locked)),
          source: firstAssign?.source || 'auto',
          score: firstAssign?.score ?? null,
          explanation: firstAssign?.explanation ? safeJsonParse(firstAssign.explanation, null) : null,
          warning: firstAssign?.warning || null,
          comment: firstAssign?.comment || null,
          updated_at: firstAssign?.updated_at || null,
        });
      } else {
        const kind = classifyPKind(row);
        const students = Number(row.students || 0);
        units.push({
          unit_key: uKey,
          part: 'P',
          kind,
          is_section: false,
          section_id: null,
          row_ids: [row.id],
          load_row_id: row.id,
          discipline_id: row.discipline_id,
          discipline_name: row.discipline_name,
          area: row.discipline_area || '',
          generic: Boolean(row.generic),
          semester: Number(row.semester),
          level: row.level,
          lang: row.lang,
          lang_required: row.lang_required || null,
          course: row.course,
          program: row.program,
          group_code: row.group_code,
          students,
          is_uv: Boolean(row.is_uv),
          hours: hP,
          has_master_doctoral_supervision: hasGradSupervision,
          oversize: (kind === 'practice' || kind === 'lab') && students > maxSectionSize,
          teacher_id: aP?.teacher_id ?? null,
          locked: Boolean(aP?.locked),
          source: aP?.source || 'auto',
          score: aP?.score ?? null,
          explanation: aP?.explanation ? safeJsonParse(aP.explanation, null) : null,
          warning: aP?.warning || null,
          comment: aP?.comment || null,
          updated_at: aP?.updated_at || null,
        });
      }
    }
  }

  return units;
}

function safeJsonParse(s, fallback) {
  if (!s) return fallback;
  if (typeof s === 'object') return s;
  try {
    return JSON.parse(s);
  } catch (_) {
    return fallback;
  }
}

function computeTeacherLoadsFromUnits(units, teachers, settings) {
  const loads = new Map();
  const norms = new Map();
  for (const t of teachers) {
    loads.set(Number(t.id), { sem1: 0, sem2: 0, total: 0 });
    norms.set(Number(t.id), computeNorm(t, settings));
  }
  for (const u of units) {
    if (!u.teacher_id) continue;
    const l = loads.get(Number(u.teacher_id));
    if (!l) continue;
    if (Number(u.semester) === 1) l.sem1 = round2(l.sem1 + u.hours);
    else l.sem2 = round2(l.sem2 + u.hours);
    l.total = round2(l.sem1 + l.sem2);
  }
  return { loads, norms };
}

function runAndPersistAllocation({ variantId, onlyUnlocked = true, userId = null }) {
  return tx(() => {
    const base = loadVariantBase(variantId);
    if (!EDITABLE_STATUSES.has(base.variant.status)) {
      throw Object.assign(new Error('Вариант заблокирован для редактирования'), { status: 409, code: 'VARIANT_LOCKED' });
    }
    if (base.variant.kind !== 'working') {
      throw Object.assign(new Error('Нельзя перераспределять эталонный вариант'), { status: 409, code: 'VARIANT_LOCKED' });
    }

    q("UPDATE variants SET status = 'allocating' WHERE id = ?", [variantId]).run();

    const storedUnits = buildStoredUnits(base);
    const lockedUnits = [];
    const lockedRowParts = new Set();

    if (onlyUnlocked) {
      for (const u of storedUnits) {
        if (u.locked) {
          lockedUnits.push({
            ...u,
            locked: true,
            locked_teacher_id: u.teacher_id,
            existing_teacher_id: u.teacher_id,
            existing_source: u.source,
            existing_comment: u.comment,
          });
          for (const rid of u.row_ids) {
            lockedRowParts.add(`${rid}:${u.part}`);
          }
        }
      }
    }

    // Delete unlocked sections (sections not referenced by any locked unit)
    const lockedSectionIds = new Set(lockedUnits.filter((u) => u.is_section && u.section_id).map((u) => u.section_id));
    for (const sec of base.sections) {
      if (!lockedSectionIds.has(sec.id)) {
        q('DELETE FROM sections WHERE id = ?', [sec.id]).run();
      }
    }

    // Build unlocked units from loadRows excluding lockedRowParts
    const existingByRowPart = new Map();
    for (const lr of base.loadRows) {
      if (lockedRowParts.has(`${lr.id}:L`)) {
        existingByRowPart.set(`${lr.id}:L`, { locked: 1, teacher_id: null });
      }
      if (lockedRowParts.has(`${lr.id}:P`)) {
        existingByRowPart.set(`${lr.id}:P`, { locked: 1, teacher_id: null });
      }
    }

    // Filter loadRows to create unlocked units cleanly
    const unlockedLoadRows = base.loadRows.map((lr) => ({
      ...lr,
      h_lecture: lockedRowParts.has(`${lr.id}:L`) ? 0 : lr.h_lecture,
      ...(lockedRowParts.has(`${lr.id}:P`)
        ? {
            h_practice: 0, h_studio: 0, h_lab: 0, h_office: 0, h_exam: 0,
            h_prereq: 0, h_written: 0, h_coursework: 0, h_practice_lead: 0,
            h_diploma: 0, h_review: 0, h_master: 0, h_doctoral: 0, h_commission: 0,
          }
        : {}),
    }));

    const { units: unlockedUnits, sections: newSections } = buildUnits(unlockedLoadRows, base.settings);

    // Insert new merged sections and map temp_section_id -> DB section id
    const tempToDbSecId = new Map();
    for (const sec of newSections) {
      const info = q(
        'INSERT INTO sections(variant_id, label, students, discipline_id, semester, lang) VALUES (?, ?, ?, ?, ?, ?)',
        [variantId, sec.label, sec.students, sec.discipline_id, sec.semester, sec.lang]
      ).run();
      tempToDbSecId.set(sec.temp_id, Number(info.lastInsertRowid));
    }

    for (const u of unlockedUnits) {
      if (u.is_section && u.temp_section_id) {
        const realId = tempToDbSecId.get(u.temp_section_id);
        u.section_id = realId;
        u.unit_key = `S${realId}`;
      }
    }

    const allUnits = [...lockedUnits, ...unlockedUnits];
    const activeTeachers = base.teachers.filter((t) => t.active !== 0);
    const result = allocate({
      units: allUnits,
      teachers: activeTeachers,
      competence: base.competence,
      settings: base.settings,
      onlyUnlocked,
    });

    const now = nowIso();
    for (const a of result.assignments) {
      if (a.locked && onlyUnlocked) continue;
      const explJson = JSON.stringify(a.explanation || {});
      for (const rowId of a.unit.row_ids) {
        q(
          `INSERT INTO assignments(
            variant_id, load_row_id, part, unit_key, teacher_id, locked, source, score, explanation, warning, comment, updated_by, updated_at
          ) VALUES (?, ?, ?, ?, ?, 0, 'auto', ?, ?, ?, NULL, ?, ?)
          ON CONFLICT(variant_id, load_row_id, part) DO UPDATE SET
            unit_key = excluded.unit_key,
            teacher_id = excluded.teacher_id,
            locked = 0,
            source = 'auto',
            score = excluded.score,
            explanation = excluded.explanation,
            warning = excluded.warning,
            updated_by = excluded.updated_by,
            updated_at = excluded.updated_at`,
          [variantId, rowId, a.unit.part, a.unit_key, a.teacher_id ?? null, a.score ?? null, explJson, a.warning ?? null, userId ?? null, now]
        ).run();
      }
    }

    const updatedBase = loadVariantBase(variantId);
    const updatedUnits = buildStoredUnits(updatedBase);
    const ctrl = runControls({
      loadRows: updatedBase.loadRows,
      units: updatedUnits,
      assignments: updatedBase.assignments,
      teachers: updatedBase.teachers,
      competence: updatedBase.competence,
      settings: updatedBase.settings,
    });

    const nextStatus = ctrl.blocking ? 'conflicts' : 'draft';
    q('UPDATE variants SET status = ?, last_protocol = ? WHERE id = ?', [
      nextStatus,
      JSON.stringify(result.protocol),
      variantId,
    ]).run();

    q(
      `INSERT INTO change_log(variant_id, unit_key, user_id, at, action, before, after, comment, state)
       VALUES (?, 'ALL', ?, ?, 'allocate', NULL, ?, ?, 'applied')`,
      [
        variantId,
        userId ?? null,
        now,
        JSON.stringify({ pctAssigned: result.protocol.pctAssigned, assignedUnits: result.protocol.assignedUnits, unassignedUnits: result.protocol.unassignedUnits }),
        onlyUnlocked ? 'Автораспределение незакреплённой нагрузки' : 'Полное автораспределение',
      ]
    ).run();

    audit(userId, 'allocate', 'variants', { variant_id: variantId, pctAssigned: result.protocol.pctAssigned, status: nextStatus });

    return { protocol: result.protocol, controls: ctrl, status: nextStatus };
  });
}

function formatUnitLabel(unitKey, unitMap) {
  if (unitKey === 'ALL') return 'Вся нагрузка варианта';
  if (unitKey === 'STATUS') return 'Статус варианта';
  const u = unitMap?.get(unitKey);
  if (!u) return unitKey;
  const kind = u.part === 'L' ? 'Лекция' : u.kind === 'practice' ? 'Практ.' : u.kind === 'lab' ? 'Лаб.' : 'Прочее';
  return `${u.discipline_name} · ${u.group_code || 'без группы'} · ${kind} · ${u.semester} сем.`;
}

function getVariantControls(variantId) {
  const base = loadVariantBase(variantId);
  const units = buildStoredUnits(base);
  return runControls({
    loadRows: base.loadRows,
    units,
    assignments: base.assignments,
    teachers: base.teachers,
    competence: base.competence,
    settings: base.settings,
  });
}

module.exports = {
  EDITABLE_STATUSES,
  loadVariantBase,
  buildStoredUnits,
  formatUnitLabel,
  computeTeacherLoadsFromUnits,
  runAndPersistAllocation,
  getVariantControls,
  safeJsonParse,
};
