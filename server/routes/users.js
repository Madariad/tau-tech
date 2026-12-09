'use strict';

const express = require('express');
const { q } = require('../db');
const { authMiddleware, requireRole, hashPassword } = require('../auth');
const { audit } = require('../audit');

const router = express.Router();
const ROLES = new Set(['admin', 'head', 'planner', 'dean', 'teacher', 'observer']);

router.get('/', authMiddleware, requireRole('admin'), (req, res) => {
  const users = q(
    `SELECT u.id, u.login, u.name, u.role, u.teacher_id, u.lang, t.full_name AS teacher_name
     FROM users u LEFT JOIN teachers t ON t.id = u.teacher_id
     ORDER BY u.id`
  ).all();
  res.json({ users });
});

router.post('/', authMiddleware, requireRole('admin'), (req, res) => {
  const { login, name, role, password, teacher_id } = req.body || {};
  const l = String(login || '').trim();
  const n = String(name || '').trim();
  if (!l || !n || !ROLES.has(role) || !password) {
    return res.status(400).json({ error: { code: 'BAD_INPUT', message: 'Заполните логин, имя, роль и пароль' } });
  }
  if (q('SELECT id FROM users WHERE login = ?', [l]).get()) {
    return res.status(409).json({ error: { code: 'DUPLICATE_LOGIN', message: 'Логин уже занят' } });
  }
  const info = q(
    'INSERT INTO users(login, name, role, pass_hash, teacher_id, lang) VALUES (?, ?, ?, ?, ?, ?)',
    [l, n, role, hashPassword(password), teacher_id ? Number(teacher_id) : null, 'ru']
  ).run();
  const id = Number(info.lastInsertRowid);
  audit(req.user.id, 'create_user', 'users', { id, login: l, role });
  res.status(201).json({
    user: q('SELECT id, login, name, role, teacher_id, lang FROM users WHERE id = ?', [id]).get(),
  });
});

router.put('/:id', authMiddleware, requireRole('admin'), (req, res) => {
  const id = Number(req.params.id);
  const cur = q('SELECT * FROM users WHERE id = ?', [id]).get();
  if (!cur) {
    return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Пользователь не найден' } });
  }
  const { name, role, teacher_id, password } = req.body || {};
  const nextName = name !== undefined ? String(name).trim() : cur.name;
  const nextRole = role !== undefined && ROLES.has(role) ? role : cur.role;
  const nextTid = teacher_id !== undefined ? (teacher_id ? Number(teacher_id) : null) : cur.teacher_id;
  const nextHash = password ? hashPassword(password) : cur.pass_hash;

  q('UPDATE users SET name = ?, role = ?, teacher_id = ?, pass_hash = ? WHERE id = ?', [
    nextName, nextRole, nextTid, nextHash, id,
  ]).run();
  audit(req.user.id, 'update_user', 'users', { id, role: nextRole });
  res.json({
    user: q('SELECT id, login, name, role, teacher_id, lang FROM users WHERE id = ?', [id]).get(),
  });
});

module.exports = router;
