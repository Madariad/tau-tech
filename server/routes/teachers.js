'use strict';

const express = require('express');
const { q } = require('../db');
const { authMiddleware, requireRole } = require('../auth');
const { audit } = require('../audit');
const { getSettings } = require('../settings');
const { computeNorm, validateTeacherRate } = require('../norms');
const { nameKey } = require('../import/xlsxUtil');

const router = express.Router();

function parseArr(s, def = []) {
  if (Array.isArray(s)) return s;
  try {
    const p = JSON.parse(s || '[]');
    return Array.isArray(p) ? p : def;
  } catch (_) {
    return def;
  }
}

function formatTeacher(t, settings, isObserver = false) {
  const normInfo = computeNorm(t, settings);
  const out = {
    ...t,
    tab_no: isObserver ? '' : t.tab_no,
    profile_areas: parseArr(t.profile_areas, []),
    languages: parseArr(t.languages, ['RU']),
    levels: parseArr(t.levels, ['bachelor']),
    allowed_kinds: parseArr(t.allowed_kinds, ['lecture', 'practice', 'lab', 'other']),
    unavailable_semesters: parseArr(t.unavailable_semesters, []),
    available_days: parseArr(t.available_days, []),
    norm: normInfo.norm,
    min_norm: normInfo.min,
    max_norm: normInfo.max,
    effective_rate: normInfo.effectiveRate,
  };
  return out;
}

router.get('/', authMiddleware, (req, res) => {
  const settings = getSettings();
  const isObserver = req.user.role === 'observer';
  const includeInactive = req.query.all === '1';
  const rows = includeInactive
    ? q('SELECT * FROM teachers ORDER BY full_name').all()
    : q('SELECT * FROM teachers WHERE active = 1 ORDER BY full_name').all();
  res.json({ teachers: rows.map((t) => formatTeacher(t, settings, isObserver)) });
});

router.get('/:id', authMiddleware, (req, res) => {
  const t = q('SELECT * FROM teachers WHERE id = ?', [Number(req.params.id)]).get();
  if (!t) {
    return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Преподаватель не найден' } });
  }
  const settings = getSettings();
  res.json({ teacher: formatTeacher(t, settings, req.user.role === 'observer') });
});

router.post('/', authMiddleware, requireRole('planner', 'head', 'admin'), (req, res) => {
  const body = req.body || {};
  const fullName = String(body.full_name || '').replace(/\s+/g, ' ').trim();
  if (!fullName) {
    return res.status(400).json({ error: { code: 'BAD_INPUT', message: 'Укажите Ф.И.О. преподавателя' } });
  }
  const settings = getSettings();
  const candidate = {
    rate: Number(body.rate ?? 1.0),
    extra_rate: Number(body.extra_rate ?? 0),
    is_head: body.is_head ? 1 : 0,
    staff_status: body.staff_status || 'штатный',
  };
  const v = validateTeacherRate(candidate, settings);
  if (!v.ok) {
    return res.status(422).json({ error: { code: v.errors[0].code, message: 'Недопустимое значение ставки для данного статуса' } });
  }

  const key = nameKey(fullName);
  const existing = q('SELECT id FROM teachers WHERE name_key = ?', [key]).get();
  if (existing) {
    return res.status(409).json({ error: { code: 'DUPLICATE_TEACHER', message: 'Преподаватель с таким именем уже существует' } });
  }

  const info = q(
    `INSERT INTO teachers(
      full_name, name_key, tab_no, position, degree, degree_profile, title,
      staff_status, rate, extra_rate, is_head, norm_override, min_override, max_override,
      education, profile_areas, languages, levels, allowed_kinds,
      unavailable_semesters, available_days, restrictions_note, admin_position,
      reduction_hours, reduction_reason, active, needs_review
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0)`,
    [
      fullName,
      key,
      String(body.tab_no || ''),
      String(body.position || 'Преподаватель'),
      String(body.degree || ''),
      String(body.degree_profile || ''),
      String(body.title || ''),
      candidate.staff_status,
      candidate.rate,
      candidate.extra_rate,
      candidate.is_head,
      body.norm_override ?? null,
      body.min_override ?? null,
      body.max_override ?? null,
      String(body.education || ''),
      JSON.stringify(parseArr(body.profile_areas, [])),
      JSON.stringify(parseArr(body.languages, ['RU'])),
      JSON.stringify(parseArr(body.levels, ['bachelor'])),
      JSON.stringify(parseArr(body.allowed_kinds, ['lecture', 'practice', 'lab', 'other'])),
      JSON.stringify(parseArr(body.unavailable_semesters, [])),
      JSON.stringify(parseArr(body.available_days, [])),
      String(body.restrictions_note || ''),
      String(body.admin_position || ''),
      Number(body.reduction_hours || 0),
      String(body.reduction_reason || ''),
    ]
  ).run();

  const created = q('SELECT * FROM teachers WHERE id = ?', [Number(info.lastInsertRowid)]).get();
  audit(req.user.id, 'create_teacher', 'teachers', { id: created.id, full_name: created.full_name });
  res.status(201).json({ teacher: formatTeacher(created, settings) });
});

router.put('/:id', authMiddleware, requireRole('planner', 'head', 'admin'), (req, res) => {
  const id = Number(req.params.id);
  const current = q('SELECT * FROM teachers WHERE id = ?', [id]).get();
  if (!current) {
    return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Преподаватель не найден' } });
  }
  const body = req.body || {};
  const settings = getSettings();

  const merged = {
    full_name: body.full_name !== undefined ? String(body.full_name).replace(/\s+/g, ' ').trim() : current.full_name,
    tab_no: body.tab_no !== undefined ? String(body.tab_no) : current.tab_no,
    position: body.position !== undefined ? String(body.position) : current.position,
    degree: body.degree !== undefined ? String(body.degree) : current.degree,
    degree_profile: body.degree_profile !== undefined ? String(body.degree_profile) : current.degree_profile,
    title: body.title !== undefined ? String(body.title) : current.title,
    staff_status: body.staff_status !== undefined ? String(body.staff_status) : current.staff_status,
    rate: body.rate !== undefined ? Number(body.rate) : current.rate,
    extra_rate: body.extra_rate !== undefined ? Number(body.extra_rate) : current.extra_rate,
    is_head: body.is_head !== undefined ? (body.is_head ? 1 : 0) : current.is_head,
    norm_override: body.norm_override !== undefined ? (body.norm_override === '' || body.norm_override === null ? null : Number(body.norm_override)) : current.norm_override,
    min_override: body.min_override !== undefined ? (body.min_override === '' || body.min_override === null ? null : Number(body.min_override)) : current.min_override,
    max_override: body.max_override !== undefined ? (body.max_override === '' || body.max_override === null ? null : Number(body.max_override)) : current.max_override,
    education: body.education !== undefined ? String(body.education) : current.education,
    profile_areas: body.profile_areas !== undefined ? JSON.stringify(parseArr(body.profile_areas, [])) : current.profile_areas,
    languages: body.languages !== undefined ? JSON.stringify(parseArr(body.languages, ['RU'])) : current.languages,
    levels: body.levels !== undefined ? JSON.stringify(parseArr(body.levels, ['bachelor'])) : current.levels,
    allowed_kinds: body.allowed_kinds !== undefined ? JSON.stringify(parseArr(body.allowed_kinds, ['lecture', 'practice', 'lab', 'other'])) : current.allowed_kinds,
    unavailable_semesters: body.unavailable_semesters !== undefined ? JSON.stringify(parseArr(body.unavailable_semesters, [])) : current.unavailable_semesters,
    available_days: body.available_days !== undefined ? JSON.stringify(parseArr(body.available_days, [])) : current.available_days,
    restrictions_note: body.restrictions_note !== undefined ? String(body.restrictions_note) : current.restrictions_note,
    admin_position: body.admin_position !== undefined ? String(body.admin_position) : current.admin_position,
    reduction_hours: body.reduction_hours !== undefined ? Number(body.reduction_hours || 0) : current.reduction_hours,
    reduction_reason: body.reduction_reason !== undefined ? String(body.reduction_reason) : current.reduction_reason,
    active: body.active !== undefined ? (body.active ? 1 : 0) : current.active,
    needs_review: body.needs_review !== undefined ? (body.needs_review ? 1 : 0) : 0,
  };

  const v = validateTeacherRate(merged, settings);
  if (!v.ok) {
    return res.status(422).json({ error: { code: v.errors[0].code, message: 'Недопустимое значение ставки для данного статуса' } });
  }

  const key = nameKey(merged.full_name);
  q(
    `UPDATE teachers SET
      full_name=?, name_key=?, tab_no=?, position=?, degree=?, degree_profile=?, title=?,
      staff_status=?, rate=?, extra_rate=?, is_head=?, norm_override=?, min_override=?, max_override=?,
      education=?, profile_areas=?, languages=?, levels=?, allowed_kinds=?,
      unavailable_semesters=?, available_days=?, restrictions_note=?, admin_position=?,
      reduction_hours=?, reduction_reason=?, active=?, needs_review=?
     WHERE id=?`,
    [
      merged.full_name, key, merged.tab_no, merged.position, merged.degree, merged.degree_profile, merged.title,
      merged.staff_status, merged.rate, merged.extra_rate, merged.is_head, merged.norm_override, merged.min_override, merged.max_override,
      merged.education, merged.profile_areas, merged.languages, merged.levels, merged.allowed_kinds,
      merged.unavailable_semesters, merged.available_days, merged.restrictions_note, merged.admin_position,
      merged.reduction_hours, merged.reduction_reason, merged.active, merged.needs_review, id,
    ]
  ).run();

  const updated = q('SELECT * FROM teachers WHERE id = ?', [id]).get();
  audit(req.user.id, 'update_teacher', 'teachers', { id, full_name: updated.full_name });
  res.json({ teacher: formatTeacher(updated, settings) });
});

router.delete('/:id', authMiddleware, requireRole('planner', 'head', 'admin'), (req, res) => {
  const id = Number(req.params.id);
  const current = q('SELECT id, full_name FROM teachers WHERE id = ?', [id]).get();
  if (!current) {
    return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Преподаватель не найден' } });
  }
  q('UPDATE teachers SET active = 0 WHERE id = ?', [id]).run();
  audit(req.user.id, 'deactivate_teacher', 'teachers', { id, full_name: current.full_name });
  res.json({ ok: true });
});

module.exports = router;
