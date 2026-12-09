'use strict';

const express = require('express');
const { q, tx, nowIso } = require('../db');
const { authMiddleware, requireRole } = require('../auth');
const { audit } = require('../audit');
const { getSettings } = require('../settings');
const { round2 } = require('../norms');
const {
  loadVariantBase,
  buildStoredUnits,
  computeTeacherLoadsFromUnits,
  getVariantControls,
  safeJsonParse,
} = require('../variantContext');

const router = express.Router();

function summarizeVariant(v) {
  const base = loadVariantBase(v.id);
  const units = buildStoredUnits(base);
  let hoursTotal = 0;
  let hoursAssigned = 0;
  for (const u of units) {
    hoursTotal = round2(hoursTotal + u.hours);
    if (u.teacher_id) hoursAssigned = round2(hoursAssigned + u.hours);
  }
  const pctAssigned = hoursTotal > 0 ? round2((hoursAssigned / hoursTotal) * 100) : 0;
  return {
    ...v,
    last_protocol: safeJsonParse(v.last_protocol, null),
    hoursTotal,
    hoursAssigned,
    pctAssigned,
  };
}

router.get('/', authMiddleware, (req, res) => {
  const yearId = req.query.year ? Number(req.query.year) : null;
  let sql = 'SELECT * FROM variants WHERE 1=1';
  const params = [];
  if (yearId) {
    sql += ' AND year_id = ?';
    params.push(yearId);
  }
  if (req.user.role === 'observer') {
    sql += " AND status = 'approved'";
  }
  sql += " ORDER BY CASE WHEN kind = 'working' THEN 0 ELSE 1 END, version DESC, id DESC";
  const rows = q(sql, params).all();
  res.json({ variants: rows.map(summarizeVariant) });
});

function cloneVariantData({ sourceId, yearId, name, status, version, parentId, userId }) {
  return tx(() => {
    const now = nowIso();
    const info = q(
      `INSERT INTO variants(year_id, name, status, kind, parent_id, created_by, created_at, version)
       VALUES (?, ?, ?, 'working', ?, ?, ?, ?)`,
      [yearId, name, status, parentId ?? null, userId ?? null, now, version]
    ).run();
    const newId = Number(info.lastInsertRowid);

    if (sourceId) {
      const oldSections = q('SELECT * FROM sections WHERE variant_id = ?', [sourceId]).all();
      const secMap = new Map();
      for (const s of oldSections) {
        const sInfo = q(
          'INSERT INTO sections(variant_id, label, students, discipline_id, semester, lang) VALUES (?, ?, ?, ?, ?, ?)',
          [newId, s.label, s.students, s.discipline_id, s.semester, s.lang]
        ).run();
        secMap.set(`S${s.id}`, `S${Number(sInfo.lastInsertRowid)}`);
      }
      const oldAssigns = q('SELECT * FROM assignments WHERE variant_id = ?', [sourceId]).all();
      for (const a of oldAssigns) {
        const newUnitKey = secMap.get(a.unit_key) || a.unit_key;
        q(
          `INSERT INTO assignments(variant_id, load_row_id, part, unit_key, teacher_id, locked, source, score, explanation, warning, comment, updated_by, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            newId, a.load_row_id, a.part, newUnitKey, a.teacher_id ?? null, a.locked,
            a.source, a.score ?? null, a.explanation ?? null, a.warning ?? null, a.comment ?? null, userId ?? null, now,
          ]
        ).run();
      }
    } else {
      const loadRows = q('SELECT * FROM load_rows WHERE year_id = ?', [yearId]).all();
      for (const lr of loadRows) {
        if (Number(lr.h_lecture || 0) > 0) {
          q(
            `INSERT INTO assignments(variant_id, load_row_id, part, unit_key, teacher_id, locked, source, updated_by, updated_at)
             VALUES (?, ?, 'L', ?, NULL, 0, 'auto', ?, ?)`,
            [newId, lr.id, `R${lr.id}:L`, userId ?? null, now]
          ).run();
        }
        const hP = round2(Number(lr.h_total || 0) - Number(lr.h_lecture || 0));
        if (hP > 0) {
          q(
            `INSERT INTO assignments(variant_id, load_row_id, part, unit_key, teacher_id, locked, source, updated_by, updated_at)
             VALUES (?, ?, 'P', ?, NULL, 0, 'auto', ?, ?)`,
            [newId, lr.id, `R${lr.id}:P`, userId ?? null, now]
          ).run();
        }
      }
    }
    return q('SELECT * FROM variants WHERE id = ?', [newId]).get();
  });
}

router.post('/', authMiddleware, requireRole('planner', 'head', 'admin'), (req, res) => {
  const { year_id, name, clone_from } = req.body || {};
  const yearId = Number(year_id || 1);
  const vName = String(name || '').trim();
  if (!vName) {
    return res.status(400).json({ error: { code: 'BAD_INPUT', message: 'Укажите название варианта' } });
  }
  const maxVer = q('SELECT COALESCE(MAX(version), 0) AS mv FROM variants WHERE year_id = ?', [yearId]).get();
  const hasLoad = q('SELECT COUNT(*) AS cnt FROM load_rows WHERE year_id = ?', [yearId]).get().cnt > 0;
  const created = cloneVariantData({
    sourceId: clone_from ? Number(clone_from) : null,
    yearId,
    name: vName,
    status: clone_from ? 'draft' : (hasLoad ? 'imported' : 'draft'),
    version: Number(maxVer.mv || 0) + 1,
    parentId: clone_from ? Number(clone_from) : null,
    userId: req.user.id,
  });
  audit(req.user.id, 'create_variant', 'variants', { id: created.id, name: created.name, clone_from });
  res.status(201).json({ variant: summarizeVariant(created) });
});

router.get('/:id', authMiddleware, (req, res, next) => {
  try {
    const base = loadVariantBase(Number(req.params.id));
    if (req.user.role === 'observer' && base.variant.status !== 'approved') {
      return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Наблюдатель может просматривать только утверждённые варианты' } });
    }
    const ctrl = getVariantControls(base.variant.id);
    const units = buildStoredUnits(base);
    let hoursTotal = 0;
    let hoursAssigned = 0;
    for (const u of units) {
      hoursTotal = round2(hoursTotal + u.hours);
      if (u.teacher_id) hoursAssigned = round2(hoursAssigned + u.hours);
    }
    const pctAssigned = hoursTotal > 0 ? round2((hoursAssigned / hoursTotal) * 100) : 0;
    res.json({
      variant: {
        ...base.variant,
        last_protocol: safeJsonParse(base.variant.last_protocol, null),
        hoursTotal,
        hoursAssigned,
        pctAssigned,
      },
      controls: {
        counts: ctrl.counts,
        equality: ctrl.equality,
        blocking: ctrl.blocking,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/transition', authMiddleware, (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const { action, comment } = req.body || {};
    const v = q('SELECT * FROM variants WHERE id = ?', [id]).get();
    if (!v) {
      return res.status(404).json({ error: { code: 'VARIANT_NOT_FOUND', message: 'Вариант не найден' } });
    }
    const role = req.user.role;
    const now = nowIso();
    const trimComment = String(comment || '').trim();

    if (action === 'submit') {
      if (!['head', 'admin'].includes(role)) {
        return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Передачу на согласование выполняет заведующий кафедрой' } });
      }
      if (!['draft', 'conflicts', 'returned'].includes(v.status)) {
        return res.status(409).json({ error: { code: 'BAD_TRANSITION', message: 'Нельзя передать на согласование из текущего статуса' } });
      }
      const ctrl = getVariantControls(id);
      if (ctrl.blocking) {
        return res.status(409).json({
          error: { code: 'BLOCKING_CONTROLS', message: `Устраните блокирующие ошибки (${ctrl.counts.blocking}) перед передачей на согласование` },
        });
      }
      tx(() => {
        q("UPDATE variants SET status = 'submitted' WHERE id = ?", [id]).run();
        q(
          `INSERT INTO change_log(variant_id, unit_key, user_id, at, action, before, after, comment, state)
           VALUES (?, 'STATUS', ?, ?, 'transition', ?, ?, ?, 'applied')`,
          [id, req.user.id, now, JSON.stringify({ status: v.status }), JSON.stringify({ status: 'submitted' }), trimComment]
        ).run();
      });
    } else if (action === 'return') {
      if (!['dean', 'admin'].includes(role)) {
        return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Возврат на доработку выполняет деканат' } });
      }
      if (!['submitted', 'agreed'].includes(v.status)) {
        return res.status(409).json({ error: { code: 'BAD_TRANSITION', message: 'Нельзя вернуть вариант в текущем статусе' } });
      }
      if (!trimComment) {
        return res.status(422).json({ error: { code: 'COMMENT_REQUIRED', message: 'Укажите причину возврата на доработку' } });
      }
      tx(() => {
        q("UPDATE variants SET status = 'returned' WHERE id = ?", [id]).run();
        q(
          `INSERT INTO change_log(variant_id, unit_key, user_id, at, action, before, after, comment, state)
           VALUES (?, 'STATUS', ?, ?, 'transition', ?, ?, ?, 'applied')`,
          [id, req.user.id, now, JSON.stringify({ status: v.status }), JSON.stringify({ status: 'returned' }), trimComment]
        ).run();
      });
    } else if (action === 'agree') {
      if (!['dean', 'admin'].includes(role)) {
        return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Согласование выполняет деканат' } });
      }
      if (v.status !== 'submitted') {
        return res.status(409).json({ error: { code: 'BAD_TRANSITION', message: 'Вариант должен быть в статусе «Передано на согласование»' } });
      }
      tx(() => {
        q("UPDATE variants SET status = 'agreed' WHERE id = ?", [id]).run();
        q(
          `INSERT INTO change_log(variant_id, unit_key, user_id, at, action, before, after, comment, state)
           VALUES (?, 'STATUS', ?, ?, 'transition', ?, ?, ?, 'applied')`,
          [id, req.user.id, now, JSON.stringify({ status: v.status }), JSON.stringify({ status: 'agreed' }), trimComment]
        ).run();
      });
    } else if (action === 'approve') {
      if (!['head', 'admin'].includes(role)) {
        return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Утверждение выполняет заведующий кафедрой' } });
      }
      if (v.status !== 'agreed') {
        return res.status(409).json({ error: { code: 'BAD_TRANSITION', message: 'Утвердить можно только согласованный деканатом вариант' } });
      }
      tx(() => {
        q("UPDATE variants SET status = 'archived' WHERE year_id = ? AND status = 'approved' AND id != ?", [v.year_id, id]).run();
        q("UPDATE variants SET status = 'approved', approved_by = ?, approved_at = ? WHERE id = ?", [req.user.id, now, id]).run();
        q(
          `INSERT INTO change_log(variant_id, unit_key, user_id, at, action, before, after, comment, state)
           VALUES (?, 'STATUS', ?, ?, 'transition', ?, ?, ?, 'applied')`,
          [id, req.user.id, now, JSON.stringify({ status: v.status }), JSON.stringify({ status: 'approved' }), trimComment]
        ).run();
      });
    } else if (action === 'new_version') {
      if (!['head', 'planner', 'admin'].includes(role)) {
        return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Недостаточно прав для создания новой версии' } });
      }
      if (!['approved', 'archived'].includes(v.status)) {
        return res.status(409).json({ error: { code: 'BAD_TRANSITION', message: 'Новая версия создаётся на основе утверждённого или архивного варианта' } });
      }
      const maxVer = q('SELECT COALESCE(MAX(version), 0) AS mv FROM variants WHERE year_id = ?', [v.year_id]).get();
      const baseName = v.name.replace(/\s*\(v\d+\)\s*$/, '');
      const nextVer = Number(maxVer.mv || v.version) + 1;
      const cloned = cloneVariantData({
        sourceId: v.id,
        yearId: v.year_id,
        name: `${baseName} (v${nextVer})`,
        status: 'draft',
        version: nextVer,
        parentId: v.id,
        userId: req.user.id,
      });
      audit(req.user.id, 'new_version', 'variants', { from: v.id, to: cloned.id });
      return res.status(201).json({ variant: summarizeVariant(cloned) });
    } else {
      return res.status(400).json({ error: { code: 'UNKNOWN_ACTION', message: 'Неизвестное действие перехода' } });
    }

    audit(req.user.id, `transition_${action}`, 'variants', { id, comment: trimComment });
    const updated = q('SELECT * FROM variants WHERE id = ?', [id]).get();
    res.json({ variant: summarizeVariant(updated) });
  } catch (err) {
    next(err);
  }
});

router.get('/:id/teachers-load', authMiddleware, (req, res, next) => {
  try {
    const base = loadVariantBase(Number(req.params.id));
    if (req.user.role === 'observer' && base.variant.status !== 'approved') {
      return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Доступ только к утверждённым вариантам' } });
    }
    const units = buildStoredUnits(base);
    const activeTeachers = base.teachers.filter((t) => t.active !== 0);
    const { loads, norms } = computeTeacherLoadsFromUnits(units, activeTeachers, base.settings);
    const isObserver = req.user.role === 'observer';

    const rows = activeTeachers.map((t) => {
      const l = loads.get(Number(t.id)) || { sem1: 0, sem2: 0, total: 0 };
      const n = norms.get(Number(t.id));
      const fillPct = n.norm > 0 ? round2((l.total / n.norm) * 100) : 0;
      let status = 'ok';
      if (l.total > n.max + 0.01) status = 'over';
      else if (l.total < n.min - 0.01) status = 'under';
      return {
        id: t.id,
        full_name: t.full_name,
        tab_no: isObserver ? '' : t.tab_no,
        position: t.position,
        degree: t.degree,
        title: t.title,
        staff_status: t.staff_status,
        rate: t.rate,
        extra_rate: t.extra_rate,
        is_head: t.is_head,
        languages: safeJsonParse(t.languages, ['RU']),
        levels: safeJsonParse(t.levels, ['bachelor']),
        sem1: l.sem1,
        sem2: l.sem2,
        total: l.total,
        norm: n.norm,
        min: n.min,
        max: n.max,
        fill_pct: fillPct,
        status,
      };
    });

    res.json({ teachers_load: rows });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
