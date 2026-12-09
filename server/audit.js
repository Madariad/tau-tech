'use strict';

const { q, nowIso } = require('./db');

function audit(userId, action, entity, details = {}) {
  q(
    'INSERT INTO audit_log(user_id, at, action, entity, details) VALUES (?, ?, ?, ?, ?)',
    [userId ?? null, nowIso(), action, entity, JSON.stringify(details ?? {})]
  ).run();
}

module.exports = { audit };
