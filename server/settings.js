'use strict';

const { q } = require('./db');

const DEFAULT_SETTINGS = {
  weights: {
    profile: 30,
    education: 20,
    degree: 15,
    experience: 15,
    norm: 15,
    continuity: 5,
  },
  baseNorm: 680,
  minPct: 0.9,
  maxPct: 1.05,
  maxRateCap: 1.5,
  headRate: 0.4,
  lectureRule: 'degree_or_title', // 'degree_or_title' | 'any'
  unknownDegreePolicy: 'warn', // 'warn' | 'forbid'
  masterRequiresDegree: true,
  noDataPolicy: 'forbid', // 'forbid' | 'allow'
  approvalIsWarning: true,
  maxSectionSize: 36,
  autoMergeGroups: true,
  semesterMaxShare: 0.75,
  integrityBonus: 0.05,
  maxTeachersPerDiscipline: 3,
  allowSubmitWithUnassigned: true,
  autoTargetPct: 85,
};

function mergeDefaults(stored) {
  const out = {
    ...DEFAULT_SETTINGS,
    ...stored,
    weights: {
      ...DEFAULT_SETTINGS.weights,
      ...(stored && stored.weights ? stored.weights : {}),
    },
  };
  return out;
}

function getSettings() {
  const rows = q('SELECT key, value FROM settings').all();
  const raw = {};
  for (const r of rows) {
    try {
      raw[r.key] = JSON.parse(r.value);
    } catch (_) {
      raw[r.key] = r.value;
    }
  }
  return mergeDefaults(raw);
}

function setSettings(patch) {
  const current = getSettings();
  const next = mergeDefaults({
    ...current,
    ...patch,
    weights: {
      ...current.weights,
      ...(patch && patch.weights ? patch.weights : {}),
    },
  });
  for (const [k, v] of Object.entries(next)) {
    q(
      'INSERT INTO settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      [k, JSON.stringify(v)]
    ).run();
  }
  return next;
}

function ensureDefaultSettings() {
  const existing = q('SELECT COUNT(*) AS cnt FROM settings').get();
  if (!existing || existing.cnt === 0) {
    setSettings(DEFAULT_SETTINGS);
  }
  return getSettings();
}

module.exports = {
  DEFAULT_SETTINGS,
  getSettings,
  setSettings,
  ensureDefaultSettings,
  mergeDefaults,
};
