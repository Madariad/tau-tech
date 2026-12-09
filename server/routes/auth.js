'use strict';

const express = require('express');
const { q } = require('../db');
const {
  COOKIE_NAME,
  verifyPassword,
  createSession,
  deleteSession,
  authMiddleware,
} = require('../auth');
const { audit } = require('../audit');

const router = express.Router();

router.post('/login', (req, res) => {
  const { login, password } = req.body || {};
  if (!login || !password) {
    return res.status(400).json({ error: { code: 'BAD_CREDENTIALS', message: 'Введите логин и пароль' } });
  }
  const user = q('SELECT * FROM users WHERE login = ?', [String(login).trim()]).get();
  if (!user || !verifyPassword(password, user.pass_hash)) {
    return res.status(401).json({ error: { code: 'BAD_CREDENTIALS', message: 'Неверный логин или пароль' } });
  }
  const token = createSession(user.id);
  res.cookie(COOKIE_NAME, token, { httpOnly: true, sameSite: 'Lax', path: '/' });
  audit(user.id, 'login', 'users', { login: user.login });
  res.json({
    user: {
      id: user.id,
      login: user.login,
      name: user.name,
      role: user.role,
      teacher_id: user.teacher_id,
      lang: user.lang,
    },
  });
});

router.post('/logout', authMiddleware, (req, res) => {
  deleteSession(req.sessionToken);
  audit(req.user.id, 'logout', 'users', {});
  res.clearCookie(COOKIE_NAME, { path: '/' });
  res.json({ ok: true });
});

router.get('/me', authMiddleware, (req, res) => {
  res.json({ user: req.user });
});

router.put('/me/lang', authMiddleware, (req, res) => {
  const lang = req.body?.lang === 'kk' ? 'kk' : 'ru';
  q('UPDATE users SET lang = ? WHERE id = ?', [lang, req.user.id]).run();
  res.json({ lang });
});

module.exports = router;
