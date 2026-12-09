'use strict';

const express = require('express');
const { q, nowIso } = require('../db');
const { authMiddleware, requireRole } = require('../auth');
const { audit } = require('../audit');

const router = express.Router();

router.get('/variants/:id/remarks', authMiddleware, (req, res) => {
  const variantId = Number(req.params.id);
  const rows = q(
    `SELECT r.*, u.name AS user_name, u.role AS user_role, t.full_name AS teacher_name
     FROM remarks r
     LEFT JOIN users u ON u.id = r.user_id
     LEFT JOIN teachers t ON t.id = r.teacher_id
     WHERE r.variant_id = ?
     ORDER BY r.id DESC`,
    [variantId]
  ).all();
  res.json({ remarks: rows });
});

router.post('/variants/:id/remarks', authMiddleware, requireRole('teacher', 'dean', 'head', 'planner', 'admin'), (req, res) => {
  const variantId = Number(req.params.id);
  const { kind, text } = req.body || {};
  const k = kind === 'agree' ? 'agree' : 'remark';
  const msg = String(text || '').trim();
  if (k === 'remark' && !msg) {
    return res.status(400).json({ error: { code: 'EMPTY_REMARK', message: 'Введите текст замечания' } });
  }
  const teacherId = req.user.role === 'teacher' ? (req.user.teacher_id || null) : (req.body?.teacher_id ? Number(req.body.teacher_id) : null);
  const info = q(
    'INSERT INTO remarks(variant_id, teacher_id, user_id, at, kind, text) VALUES (?, ?, ?, ?, ?, ?)',
    [variantId, teacherId, req.user.id, nowIso(), k, msg || 'Согласовано преподавателем']
  ).run();
  audit(req.user.id, `remark_${k}`, 'variants', { variant_id: variantId, remark_id: Number(info.lastInsertRowid) });
  res.status(201).json({
    remark: q(
      `SELECT r.*, u.name AS user_name, u.role AS user_role, t.full_name AS teacher_name
       FROM remarks r
       LEFT JOIN users u ON u.id = r.user_id
       LEFT JOIN teachers t ON t.id = r.teacher_id
       WHERE r.id = ?`,
      [Number(info.lastInsertRowid)]
    ).get(),
  });
});

module.exports = router;
