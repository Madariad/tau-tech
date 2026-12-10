'use strict';

const express = require('express');
const { q, tx, nowIso } = require('../db');
const { authMiddleware, requireRole } = require('../auth');
const { audit } = require('../audit');
const { round2 } = require('../norms');
const { checkHard } = require('../engine/rules');
const { score } = require('../engine/score');
const {
  EDITABLE_STATUSES,
  loadVariantBase,
  buildStoredUnits,
  formatUnitLabel,
  computeTeacherLoadsFromUnits,
  runAndPersistAllocation,
  safeJsonParse,
} = require('../variantContext');

const router = express.Router();

router.post('/variants/:id/allocate', authMiddleware, requireRole('head', 'planner', 'admin'), (req, res, next) => {
  try {
    const onlyUnlocked = req.body?.onlyUnlocked !== false;
    const out = runAndPersistAllocation({
      variantId: Number(req.params.id),
      onlyUnlocked,
      userId: req.user.id,
    });
    res.json(out);
  } catch (err) {
    next(err);
  }
});

router.get('/variants/:id/units', authMiddleware, (req, res, next) => {
  try {
    const variantId = Number(req.params.id);
    const base = loadVariantBase(variantId);
    if (req.user.role === 'observer' && base.variant.status !== 'approved') {
      return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Доступ только к утверждённым вариантам' } });
    }
    let units = buildStoredUnits(base);
    if (req.user.role === 'teacher') {
      units = units.filter((u) => Number(u.teacher_id) === Number(req.user.teacher_id));
    }

    const teacherMap = new Map(base.teachers.map((t) => [Number(t.id), t]));
    const pendingRows = q(
      "SELECT * FROM change_log WHERE variant_id = ? AND state = 'pending' ORDER BY id DESC",
      [variantId]
    ).all();
    const pendingByUnit = new Map();
    for (const p of pendingRows) {
      if (!pendingByUnit.has(p.unit_key)) {
        pendingByUnit.set(p.unit_key, { ...p, after: safeJsonParse(p.after, null) });
      }
    }

    const semester = req.query.semester ? Number(req.query.semester) : null;
    const level = req.query.level ? String(req.query.level) : null;
    const lang = req.query.lang ? String(req.query.lang).toUpperCase() : null;
    const filter = req.query.filter ? String(req.query.filter) : 'all';
    const search = req.query.q ? String(req.query.q).trim().toLowerCase() : '';

    let out = units.map((u) => {
      const t = u.teacher_id ? teacherMap.get(Number(u.teacher_id)) : null;
      const pending = pendingByUnit.get(u.unit_key) || null;
      return {
        ...u,
        teacher_name: t ? t.full_name : null,
        teacher_position: t ? t.position : null,
        pending_change: pending
          ? {
              id: pending.id,
              teacher_id: pending.after?.teacher_id ?? null,
              teacher_name: pending.after?.teacher_id ? (teacherMap.get(Number(pending.after.teacher_id))?.full_name || null) : null,
              comment: pending.comment,
            }
          : null,
      };
    });

    if (semester) out = out.filter((u) => u.semester === semester);
    if (level) out = out.filter((u) => u.level === level);
    if (lang) out = out.filter((u) => u.lang === lang);
    if (filter === 'unassigned') out = out.filter((u) => !u.teacher_id);
    else if (filter === 'locked') out = out.filter((u) => u.locked);
    else if (filter === 'warnings') out = out.filter((u) => Boolean(u.warning) || u.oversize);
    else if (filter === 'pending') out = out.filter((u) => Boolean(u.pending_change));
    if (search) {
      out = out.filter(
        (u) =>
          (u.discipline_name || '').toLowerCase().includes(search) ||
          (u.group_code || '').toLowerCase().includes(search) ||
          (u.teacher_name || '').toLowerCase().includes(search)
      );
    }

    res.json({ units: out });
  } catch (err) {
    next(err);
  }
});

router.get('/variants/:id/units/:unitKey/candidates', authMiddleware, (req, res, next) => {
  try {
    const variantId = Number(req.params.id);
    const unitKey = decodeURIComponent(req.params.unitKey);
    const base = loadVariantBase(variantId);
    const units = buildStoredUnits(base);
    const unit = units.find((u) => u.unit_key === unitKey);
    if (!unit) {
      return res.status(404).json({ error: { code: 'UNIT_NOT_FOUND', message: 'Единица нагрузки не найдена' } });
    }

    const activeTeachers = base.teachers.filter((t) => t.active !== 0);
    const { loads, norms } = computeTeacherLoadsFromUnits(units, activeTeachers, base.settings);
    const compMap = new Map(base.competence.map((c) => [`${c.teacher_id}:${c.discipline_id}`, c]));

    const groupOwnersMap = new Map();
    const disciplineOwnersMap = new Map();
    for (const u of units) {
      if (!u.teacher_id || u.unit_key === unit.unit_key) continue;
      const tid = Number(u.teacher_id);
      const gk = `${u.discipline_id}:${u.semester}:${u.lang || ''}`;
      if (!groupOwnersMap.has(gk)) groupOwnersMap.set(gk, new Set());
      groupOwnersMap.get(gk).add(tid);
      if (!disciplineOwnersMap.has(Number(u.discipline_id))) disciplineOwnersMap.set(Number(u.discipline_id), new Set());
      disciplineOwnersMap.get(Number(u.discipline_id)).add(tid);
    }

    const candidates = activeTeachers.map((t) => {
      const tid = Number(t.id);
      const curLoad = loads.get(tid);
      // Exclude current unit hours if already assigned to this teacher
      const isCurrent = Number(unit.teacher_id) === tid;
      const loadBefore = {
        sem1: isCurrent && unit.semester === 1 ? round2(curLoad.sem1 - unit.hours) : curLoad.sem1,
        sem2: isCurrent && unit.semester === 2 ? round2(curLoad.sem2 - unit.hours) : curLoad.sem2,
        total: isCurrent ? round2(curLoad.total - unit.hours) : curLoad.total,
      };
      const normInfo = norms.get(tid);
      const comp = compMap.get(`${tid}:${unit.discipline_id}`) || null;

      // Ignore PINNED_OTHER check in candidates preview so user sees qualification cleanly
      const chk = checkHard(t, { ...unit, locked: false, locked_teacher_id: null }, {
        settings: base.settings,
        competence: comp,
        teacherLoad: loadBefore,
        normInfo,
      });
      const sc = score(t, unit, {
        settings: base.settings,
        competence: comp,
        teacherLoad: loadBefore,
        normInfo,
        groupOwnersMap,
        disciplineOwnersMap,
      });

      return {
        teacher_id: tid,
        full_name: t.full_name,
        position: t.position,
        degree: t.degree,
        title: t.title,
        rate: t.rate,
        extra_rate: t.extra_rate,
        is_head: t.is_head,
        is_current: isCurrent,
        ok: chk.ok,
        fails: chk.fails,
        warns: chk.warns,
        score: sc.total,
        parts: sc.parts,
        load: curLoad,
        load_before: loadBefore,
        normInfo,
      };
    });

    candidates.sort((a, b) => {
      if (a.ok !== b.ok) return a.ok ? -1 : 1;
      if (a.ok && Math.abs(b.score - a.score) > 1e-6) return b.score - a.score;
      if (!a.ok && a.fails.length !== b.fails.length) return a.fails.length - b.fails.length;
      return a.full_name.localeCompare(b.full_name);
    });

    res.json({ unit, candidates });
  } catch (err) {
    next(err);
  }
});

function applyManualAssignment(variantId, unit, teacherId, comment, warning, userId, now) {
  const expl = {
    ...(unit.explanation || {}),
    manual: true,
    manual_comment: comment || '',
    reasons: [{ code: teacherId ? 'MANUAL_ASSIGN' : 'MANUAL_UNASSIGN', params: {} }],
  };
  for (const rowId of unit.row_ids) {
    q(
      `UPDATE assignments SET
        teacher_id = ?,
        locked = ?,
        source = 'manual',
        warning = ?,
        comment = ?,
        explanation = ?,
        updated_by = ?,
        updated_at = ?
       WHERE variant_id = ? AND load_row_id = ? AND part = ?`,
      [
        teacherId ?? null,
        teacherId ? 1 : 0,
        warning || null,
        comment || '',
        JSON.stringify(expl),
        userId,
        now,
        variantId,
        rowId,
        unit.part,
      ]
    ).run();
  }
}

router.post('/variants/:id/assign', authMiddleware, requireRole('head', 'planner', 'admin'), (req, res, next) => {
  try {
    const variantId = Number(req.params.id);
    const { unit_key, teacher_id, comment, expected_updated_at } = req.body || {};
    if (!unit_key) {
      return res.status(400).json({ error: { code: 'BAD_INPUT', message: 'Не указана единица нагрузки' } });
    }

    const base = loadVariantBase(variantId);
    if (!EDITABLE_STATUSES.has(base.variant.status) || base.variant.kind !== 'working') {
      return res.status(409).json({ error: { code: 'VARIANT_LOCKED', message: 'Вариант заблокирован для редактирования' } });
    }

    const units = buildStoredUnits(base);
    const unit = units.find((u) => u.unit_key === unit_key);
    if (!unit) {
      return res.status(404).json({ error: { code: 'UNIT_NOT_FOUND', message: 'Единица нагрузки не найдена' } });
    }

    if (expected_updated_at && unit.updated_at && expected_updated_at !== unit.updated_at) {
      return res.status(409).json({
        error: { code: 'STALE', message: 'Назначение уже было изменено другим пользователем. Обновите экран.' },
      });
    }

    const tid = teacher_id ? Number(teacher_id) : null;
    const trimComment = String(comment || '').trim();
    let warnStr = null;

    if (tid) {
      const teacher = base.teachers.find((t) => Number(t.id) === tid);
      if (!teacher) {
        return res.status(404).json({ error: { code: 'TEACHER_NOT_FOUND', message: 'Преподаватель не найден' } });
      }
      const { loads, norms } = computeTeacherLoadsFromUnits(units, base.teachers, base.settings);
      const curLoad = loads.get(tid) || { sem1: 0, sem2: 0, total: 0 };
      const isCurrent = Number(unit.teacher_id) === tid;
      const loadBefore = {
        sem1: isCurrent && unit.semester === 1 ? round2(curLoad.sem1 - unit.hours) : curLoad.sem1,
        sem2: isCurrent && unit.semester === 2 ? round2(curLoad.sem2 - unit.hours) : curLoad.sem2,
        total: isCurrent ? round2(curLoad.total - unit.hours) : curLoad.total,
      };
      const comp = base.competence.find((c) => Number(c.teacher_id) === tid && Number(c.discipline_id) === Number(unit.discipline_id)) || null;
      const chk = checkHard(teacher, { ...unit, locked: false, locked_teacher_id: null }, {
        settings: base.settings,
        competence: comp,
        teacherLoad: loadBefore,
        normInfo: norms.get(tid),
      });

      if (!chk.ok) {
        if (!['head', 'admin'].includes(req.user.role)) {
          return res.status(403).json({
            error: {
              code: 'HEAD_ONLY_OVERRIDE',
              message: 'Назначение при нарушении обязательных ограничений доступно только заведующему кафедрой',
            },
          });
        }
        if (!trimComment) {
          return res.status(422).json({
            error: { code: 'COMMENT_REQUIRED', message: 'Укажите обоснование (комментарий) для назначения с нарушением ограничений' },
          });
        }
        warnStr = chk.fails.map((f) => f.code).concat(chk.warns.map((w) => w.code)).join(',');
      } else if (chk.warns.length > 0) {
        if (!trimComment) {
          return res.status(422).json({
            error: { code: 'COMMENT_REQUIRED', message: 'Требуется комментарий для подтверждения назначения с предупреждением' },
          });
        }
        warnStr = chk.warns.map((w) => w.code).join(',');
      }
    }

    const now = nowIso();
    const beforeSnap = {
      teacher_id: unit.teacher_id ?? null,
      locked: unit.locked ? 1 : 0,
      source: unit.source,
      warning: unit.warning,
      comment: unit.comment,
    };
    const afterSnap = {
      teacher_id: tid,
      locked: tid ? 1 : 0,
      source: 'manual',
      warning: warnStr,
      comment: trimComment,
    };

    const action = tid ? 'assign' : 'unassign';

    if (req.user.role === 'planner') {
      // ТЗ §5: every manual change by planner takes effect only after head approval
      const info = q(
        `INSERT INTO change_log(variant_id, unit_key, user_id, at, action, before, after, comment, state)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending')`,
        [variantId, unit_key, req.user.id, now, action, JSON.stringify(beforeSnap), JSON.stringify(afterSnap), trimComment]
      ).run();
      audit(req.user.id, `propose_${action}`, 'change_log', { variant_id: variantId, unit_key, teacher_id: tid });
      return res.json({
        pending: true,
        change: q('SELECT * FROM change_log WHERE id = ?', [Number(info.lastInsertRowid)]).get(),
      });
    }

    tx(() => {
      applyManualAssignment(variantId, unit, tid, trimComment, warnStr, req.user.id, now);
      q(
        `INSERT INTO change_log(variant_id, unit_key, user_id, at, action, before, after, comment, state)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'applied')`,
        [variantId, unit_key, req.user.id, now, action, JSON.stringify(beforeSnap), JSON.stringify(afterSnap), trimComment]
      ).run();
      audit(req.user.id, action, 'assignments', { variant_id: variantId, unit_key, teacher_id: tid });
    });

    res.json({ pending: false, ok: true });
  } catch (err) {
    next(err);
  }
});

router.post('/variants/:id/lock', authMiddleware, requireRole('head', 'planner', 'admin'), (req, res, next) => {
  try {
    const variantId = Number(req.params.id);
    const { unit_key, locked } = req.body || {};
    const base = loadVariantBase(variantId);
    if (!EDITABLE_STATUSES.has(base.variant.status) || base.variant.kind !== 'working') {
      return res.status(409).json({ error: { code: 'VARIANT_LOCKED', message: 'Вариант заблокирован для редактирования' } });
    }
    const lockInt = locked ? 1 : 0;
    const now = nowIso();
    tx(() => {
      q('UPDATE assignments SET locked = ?, updated_by = ?, updated_at = ? WHERE variant_id = ? AND unit_key = ?', [
        lockInt, req.user.id, now, variantId, unit_key,
      ]).run();
      q(
        `INSERT INTO change_log(variant_id, unit_key, user_id, at, action, before, after, comment, state)
         VALUES (?, ?, ?, ?, ?, NULL, ?, '', 'applied')`,
        [variantId, unit_key, req.user.id, now, lockInt ? 'lock' : 'unlock', JSON.stringify({ locked: lockInt })]
      ).run();
    });
    res.json({ ok: true, locked: Boolean(lockInt) });
  } catch (err) {
    next(err);
  }
});

router.post('/variants/:id/undo', authMiddleware, requireRole('head', 'admin'), (req, res, next) => {
  try {
    const variantId = Number(req.params.id);
    const base = loadVariantBase(variantId);
    if (!EDITABLE_STATUSES.has(base.variant.status) || base.variant.kind !== 'working') {
      return res.status(409).json({ error: { code: 'VARIANT_LOCKED', message: 'Вариант заблокирован для редактирования' } });
    }
    const last = q(
      `SELECT * FROM change_log
       WHERE variant_id = ? AND state = 'applied' AND action IN ('assign','unassign')
       ORDER BY id DESC LIMIT 1`,
      [variantId]
    ).get();
    if (!last) {
      return res.status(404).json({ error: { code: 'NOTHING_TO_UNDO', message: 'Нет ручных изменений для отмены' } });
    }

    const before = safeJsonParse(last.before, {});
    const now = nowIso();
    tx(() => {
      q(
        `UPDATE assignments SET
          teacher_id = ?,
          locked = ?,
          source = ?,
          warning = ?,
          comment = ?,
          updated_by = ?,
          updated_at = ?
         WHERE variant_id = ? AND unit_key = ?`,
        [
          before.teacher_id ?? null,
          before.locked ? 1 : 0,
          before.source || 'auto',
          before.warning ?? null,
          before.comment ?? null,
          req.user.id,
          now,
          variantId,
          last.unit_key,
        ]
      ).run();
      q("UPDATE change_log SET state = 'undone' WHERE id = ?", [last.id]).run();
      q(
        `INSERT INTO change_log(variant_id, unit_key, user_id, at, action, before, after, comment, state)
         VALUES (?, ?, ?, ?, 'undo', ?, ?, ?, 'applied')`,
        [variantId, last.unit_key, req.user.id, now, last.after, last.before, `Отмена изменения #${last.id}`]
      ).run();
      audit(req.user.id, 'undo', 'assignments', { variant_id: variantId, change_id: last.id, unit_key: last.unit_key });
    });

    res.json({ ok: true, undone_id: last.id, unit_key: last.unit_key });
  } catch (err) {
    next(err);
  }
});

router.get('/variants/:id/changes', authMiddleware, (req, res) => {
  const id = Number(req.params.id);
  let unitMap = new Map();
  try {
    unitMap = new Map(buildStoredUnits(loadVariantBase(id)).map((u) => [u.unit_key, u]));
  } catch (_) {}
  const rows = q(
    `SELECT cl.*, u.name AS user_name, u.role AS user_role
     FROM change_log cl
     LEFT JOIN users u ON u.id = cl.user_id
     WHERE cl.variant_id = ?
     ORDER BY cl.id DESC`,
    [id]
  ).all();
  res.json({
    changes: rows.map((r) => ({
      ...r,
      unit_label: formatUnitLabel(r.unit_key, unitMap),
      before: safeJsonParse(r.before, null),
      after: safeJsonParse(r.after, null),
    })),
  });
});

router.post('/changes/:id/approve', authMiddleware, requireRole('head', 'admin'), (req, res, next) => {
  try {
    const ch = q('SELECT * FROM change_log WHERE id = ?', [Number(req.params.id)]).get();
    if (!ch || ch.state !== 'pending') {
      return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Ожидающее изменение не найдено' } });
    }
    const base = loadVariantBase(ch.variant_id);
    if (!EDITABLE_STATUSES.has(base.variant.status)) {
      return res.status(409).json({ error: { code: 'VARIANT_LOCKED', message: 'Вариант заблокирован' } });
    }
    const units = buildStoredUnits(base);
    const unit = units.find((u) => u.unit_key === ch.unit_key);
    if (!unit) {
      return res.status(404).json({ error: { code: 'UNIT_NOT_FOUND', message: 'Единица нагрузки не найдена' } });
    }
    const after = safeJsonParse(ch.after, {});
    const now = nowIso();

    tx(() => {
      applyManualAssignment(
        ch.variant_id,
        unit,
        after.teacher_id ?? null,
        after.comment || ch.comment || '',
        after.warning ?? null,
        req.user.id,
        now
      );
      q("UPDATE change_log SET state = 'applied' WHERE id = ?", [ch.id]).run();
      audit(req.user.id, 'approve_change', 'change_log', { change_id: ch.id, unit_key: ch.unit_key });
    });

    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.post('/changes/:id/reject', authMiddleware, requireRole('head', 'admin'), (req, res) => {
  const ch = q('SELECT * FROM change_log WHERE id = ?', [Number(req.params.id)]).get();
  if (!ch || ch.state !== 'pending') {
    return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Ожидающее изменение не найдено' } });
  }
  q("UPDATE change_log SET state = 'rejected' WHERE id = ?", [ch.id]).run();
  audit(req.user.id, 'reject_change', 'change_log', { change_id: ch.id, unit_key: ch.unit_key });
  res.json({ ok: true });
});

module.exports = router;
