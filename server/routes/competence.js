'use strict';

const express = require('express');
const { q } = require('../db');
const { authMiddleware, requireRole } = require('../auth');
const { audit } = require('../audit');

const router = express.Router();

const VALID_STATUSES = new Set(['priority', 'allowed', 'approval', 'forbidden', 'unknown']);
const VALID_PRIORITY = new Set(['high', 'mid', 'low']);

router.get('/', authMiddleware, (req, res) => {
  const teacherId = req.query.teacher ? Number(req.query.teacher) : null;
  const disciplineId = req.query.discipline ? Number(req.query.discipline) : null;
  let sql = `
    SELECT c.*, t.full_name AS teacher_name, d.name AS discipline_name
    FROM competence c
    JOIN teachers t ON t.id = c.teacher_id
    JOIN disciplines d ON d.id = c.discipline_id
    WHERE t.active = 1
  `;
  const params = [];
  if (teacherId) {
    sql += ' AND c.teacher_id = ?';
    params.push(teacherId);
  }
  if (disciplineId) {
    sql += ' AND c.discipline_id = ?';
    params.push(disciplineId);
  }
  sql += ' ORDER BY t.full_name, d.name';
  res.json({ competence: q(sql, params).all() });
});

router.put('/', authMiddleware, requireRole('planner', 'head', 'admin'), (req, res) => {
  const { teacher_id, discipline_id, patch } = req.body || {};
  const tid = Number(teacher_id);
  const did = Number(discipline_id);
  if (!tid || !did || !patch || typeof patch !== 'object') {
    return res.status(400).json({ error: { code: 'BAD_INPUT', message: 'Некорректные параметры матрицы компетенций' } });
  }

  const cur = q('SELECT * FROM competence WHERE teacher_id = ? AND discipline_id = ?', [tid, did]).get() || {
    teacher_id: tid,
    discipline_id: did,
    lecture: 'unknown',
    practice: 'unknown',
    lab: 'unknown',
    other: 'unknown',
    level_master: 0,
    level_doctoral: 0,
    priority: 'mid',
    experience_years: 0,
    taught_before: 0,
  };

  const next = {
    lecture: VALID_STATUSES.has(patch.lecture) ? patch.lecture : cur.lecture,
    practice: VALID_STATUSES.has(patch.practice) ? patch.practice : cur.practice,
    lab: VALID_STATUSES.has(patch.lab) ? patch.lab : cur.lab,
    other: VALID_STATUSES.has(patch.other) ? patch.other : cur.other,
    level_master: patch.level_master !== undefined ? (patch.level_master ? 1 : 0) : cur.level_master,
    level_doctoral: patch.level_doctoral !== undefined ? (patch.level_doctoral ? 1 : 0) : cur.level_doctoral,
    priority: VALID_PRIORITY.has(patch.priority) ? patch.priority : cur.priority,
    experience_years: patch.experience_years !== undefined ? Math.max(0, Number(patch.experience_years || 0)) : cur.experience_years,
    taught_before: patch.taught_before !== undefined ? (patch.taught_before ? 1 : 0) : cur.taught_before,
  };

  q(
    `INSERT INTO competence(
      teacher_id, discipline_id, lecture, practice, lab, other,
      level_master, level_doctoral, priority, experience_years, taught_before
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(teacher_id, discipline_id) DO UPDATE SET
      lecture = excluded.lecture,
      practice = excluded.practice,
      lab = excluded.lab,
      other = excluded.other,
      level_master = excluded.level_master,
      level_doctoral = excluded.level_doctoral,
      priority = excluded.priority,
      experience_years = excluded.experience_years,
      taught_before = excluded.taught_before`,
    [
      tid, did, next.lecture, next.practice, next.lab, next.other,
      next.level_master, next.level_doctoral, next.priority, next.experience_years, next.taught_before,
    ]
  ).run();

  const updated = q('SELECT * FROM competence WHERE teacher_id = ? AND discipline_id = ?', [tid, did]).get();
  audit(req.user.id, 'update_competence', 'competence', { teacher_id: tid, discipline_id: did, patch });
  res.json({ competence: updated });
});

module.exports = router;
