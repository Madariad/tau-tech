'use strict';

const express = require('express');
const { q } = require('../db');
const { authMiddleware, requireRole } = require('../auth');
const { audit } = require('../audit');

const router = express.Router();

router.get('/', authMiddleware, (req, res) => {
  const rows = q('SELECT * FROM years ORDER BY id DESC').all();
  res.json({ years: rows });
});

router.post('/', authMiddleware, requireRole('admin', 'head', 'planner'), (req, res) => {
  const title = String(req.body?.title || '').trim();
  if (!title) {
    return res.status(400).json({ error: { code: 'BAD_INPUT', message: 'Укажите учебный год' } });
  }
  const existing = q('SELECT * FROM years WHERE title = ?', [title]).get();
  if (existing) {
    return res.status(409).json({ error: { code: 'DUPLICATE_YEAR', message: 'Такой учебный год уже существует' } });
  }
  const info = q('INSERT INTO years(title) VALUES (?)', [title]).run();
  const year = q('SELECT * FROM years WHERE id = ?', [Number(info.lastInsertRowid)]).get();
  audit(req.user.id, 'create_year', 'years', { year });
  res.status(201).json({ year });
});

module.exports = router;
