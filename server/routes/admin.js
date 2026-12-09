'use strict';

const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const { getDb, q } = require('../db');
const { authMiddleware, requireRole } = require('../auth');
const { audit } = require('../audit');

const BACKUP_DIR = path.join(__dirname, '..', '..', 'data', 'backups');
const router = express.Router();

function formatStamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

router.post('/admin/backup', authMiddleware, requireRole('admin'), (req, res, next) => {
  try {
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
    const name = `app-${formatStamp()}.db`;
    const target = path.join(BACKUP_DIR, name).replace(/\\/g, '/').replace(/'/g, "''");
    getDb().exec(`VACUUM INTO '${target}'`);
    audit(req.user.id, 'backup', 'system', { name });
    const stat = fs.statSync(path.join(BACKUP_DIR, name));
    res.status(201).json({ backup: { name, size: stat.size, created_at: stat.mtime.toISOString() } });
  } catch (err) {
    next(err);
  }
});

router.get('/admin/backups', authMiddleware, requireRole('admin'), (req, res) => {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const files = fs.readdirSync(BACKUP_DIR)
    .filter((f) => f.endsWith('.db'))
    .map((f) => {
      const st = fs.statSync(path.join(BACKUP_DIR, f));
      return { name: f, size: st.size, created_at: st.mtime.toISOString() };
    })
    .sort((a, b) => b.name.localeCompare(a.name));
  res.json({ backups: files });
});

router.get('/admin/backups/:name', authMiddleware, requireRole('admin'), (req, res) => {
  const name = String(req.params.name || '');
  if (!/^[a-zA-Z0-9._-]+\.db$/.test(name)) {
    return res.status(400).json({ error: { code: 'BAD_FILENAME', message: 'Недопустимое имя файла' } });
  }
  const full = path.join(BACKUP_DIR, name);
  if (!fs.existsSync(full)) {
    return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Резервная копия не найдена' } });
  }
  res.download(full, name);
});

router.get('/audit', authMiddleware, requireRole('admin', 'head'), (req, res) => {
  const limit = Math.min(500, Math.max(10, Number(req.query.limit || 100)));
  const rows = q(
    `SELECT a.*, u.name AS user_name, u.login AS user_login, u.role AS user_role
     FROM audit_log a LEFT JOIN users u ON u.id = a.user_id
     ORDER BY a.id DESC LIMIT ?`,
    [limit]
  ).all();
  res.json({
    audit: rows.map((r) => ({
      ...r,
      details: (() => { try { return JSON.parse(r.details || '{}'); } catch (_) { return {}; } })(),
    })),
  });
});

module.exports = router;
