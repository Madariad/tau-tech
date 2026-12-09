'use strict';

const crypto = require('node:crypto');
const { q, nowIso } = require('./db');

const COOKIE_NAME = 'sid';
const ROLE_LABELS_RU = {
  admin: 'Администратор',
  head: 'Заведующий кафедрой',
  planner: 'Ответственный по кафедре',
  dean: 'Деканат',
  teacher: 'Преподаватель',
  observer: 'Наблюдатель',
};

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, hex] = storedHash.split(':');
  const expected = Buffer.from(hex, 'hex');
  const actual = crypto.scryptSync(String(password), salt, 64);
  if (expected.length !== actual.length) return false;
  return crypto.timingSafeEqual(expected, actual);
}

function parseCookies(cookieHeader) {
  const out = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    try {
      out[k] = decodeURIComponent(v);
    } catch (_) {
      out[k] = v;
    }
  }
  return out;
}

function createSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  q('INSERT INTO sessions(token, user_id, created_at) VALUES (?, ?, ?)', [token, userId, nowIso()]).run();
  return token;
}

function deleteSession(token) {
  if (!token) return;
  q('DELETE FROM sessions WHERE token = ?', [token]).run();
}

function getUserBySession(token) {
  if (!token) return null;
  const row = q(
    `SELECT u.id, u.login, u.name, u.role, u.teacher_id, u.lang
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token = ?`,
    [token]
  ).get();
  return row || null;
}

function authMiddleware(req, res, next) {
  const cookies = parseCookies(req.headers.cookie);
  const token = cookies[COOKIE_NAME] || null;
  const user = getUserBySession(token);
  if (!user) {
    return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Требуется авторизация' } });
  }
  req.user = user;
  req.sessionToken = token;
  next();
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Требуется авторизация' } });
    }
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({
        error: {
          code: 'FORBIDDEN',
          message: `Недостаточно прав для роли «${ROLE_LABELS_RU[req.user.role] || req.user.role}»`,
        },
      });
    }
    next();
  };
}

module.exports = {
  COOKIE_NAME,
  ROLE_LABELS_RU,
  hashPassword,
  verifyPassword,
  parseCookies,
  createSession,
  deleteSession,
  getUserBySession,
  authMiddleware,
  requireRole,
};
