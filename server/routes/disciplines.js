'use strict';

const express = require('express');
const { q } = require('../db');
const { authMiddleware, requireRole } = require('../auth');
const { audit } = require('../audit');

const router = express.Router();

router.get('/', authMiddleware, (req, res) => {
  const yearId = req.query.year ? Number(req.query.year) : null;
  const rows = yearId
    ? q(
        `SELECT d.*,
           COALESCE(SUM(lr.h_total), 0) AS hours_total,
           COUNT(lr.id) AS rows_count
         FROM disciplines d
         LEFT JOIN load_rows lr ON lr.discipline_id = d.id AND lr.year_id = ?
         GROUP BY d.id
         ORDER BY d.name`,
        [yearId]
      ).all()
    : q('SELECT * FROM disciplines ORDER BY name').all();
  res.json({ disciplines: rows });
});

router.put('/:id', authMiddleware, requireRole('planner', 'head', 'admin'), (req, res) => {
  const id = Number(req.params.id);
  const cur = q('SELECT * FROM disciplines WHERE id = ?', [id]).get();
  if (!cur) {
    return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Дисциплина не найдена' } });
  }
  const b = req.body || {};
  const name = b.name !== undefined ? String(b.name).trim() : cur.name;
  const code = b.code !== undefined ? String(b.code).trim() : cur.code;
  const area = b.area !== undefined ? String(b.area).trim() : cur.area;
  const generic = b.generic !== undefined ? (b.generic ? 1 : 0) : cur.generic;

  q('UPDATE disciplines SET name = ?, code = ?, area = ?, generic = ? WHERE id = ?', [
    name, code, area, generic, id,
  ]).run();
  audit(req.user.id, 'update_discipline', 'disciplines', { id, area, generic });
  res.json({ discipline: q('SELECT * FROM disciplines WHERE id = ?', [id]).get() });
});

module.exports = router;
