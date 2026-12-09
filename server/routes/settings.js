'use strict';

const express = require('express');
const { authMiddleware, requireRole } = require('../auth');
const { getSettings, setSettings } = require('../settings');
const { audit } = require('../audit');

const router = express.Router();

router.get('/', authMiddleware, (req, res) => {
  res.json({ settings: getSettings() });
});

router.put('/', authMiddleware, requireRole('admin'), (req, res) => {
  const next = setSettings(req.body || {});
  audit(req.user.id, 'update_settings', 'settings', { keys: Object.keys(req.body || {}) });
  res.json({ settings: next });
});

module.exports = router;
