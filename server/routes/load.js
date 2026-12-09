'use strict';

const express = require('express');
const { q } = require('../db');
const { authMiddleware } = require('../auth');

const router = express.Router();

router.get('/', authMiddleware, (req, res) => {
  const yearId = Number(req.query.year || 1);
  const semester = req.query.semester ? Number(req.query.semester) : null;
  const level = req.query.level ? String(req.query.level) : null;
  const query = req.query.q ? String(req.query.q).trim().toLowerCase() : null;

  let sql = `
    SELECT lr.*, d.name AS discipline_name
    FROM load_rows lr
    JOIN disciplines d ON d.id = lr.discipline_id
    WHERE lr.year_id = ?
  `;
  const params = [yearId];
  if (semester) {
    sql += ' AND lr.semester = ?';
    params.push(semester);
  }
  if (level) {
    sql += ' AND lr.level = ?';
    params.push(level);
  }
  sql += ' ORDER BY lr.semester, lr.level, lr.lang, lr.src_row, lr.id';

  let rows = q(sql, params).all();
  if (query) {
    rows = rows.filter((r) =>
      (r.discipline_name || '').toLowerCase().includes(query) ||
      (r.group_code || '').toLowerCase().includes(query) ||
      (r.program || '').toLowerCase().includes(query)
    );
  }
  res.json({ load_rows: rows });
});

module.exports = router;
