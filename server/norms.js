'use strict';

const { DEFAULT_SETTINGS } = require('./settings');

const ALLOWED_RATES = [0.25, 0.5, 0.75, 1.0, 1.25, 1.5];

function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

function validateTeacherRate(teacher, settings = DEFAULT_SETTINGS) {
  const rate = Number(teacher.rate ?? 1.0);
  const extraRate = Number(teacher.extra_rate ?? 0);
  const isHead = Boolean(teacher.is_head);
  const staffStatus = teacher.staff_status || 'штатный';
  const maxRateCap = Number(settings.maxRateCap ?? 1.5);

  const errors = [];
  if (!ALLOWED_RATES.some((r) => Math.abs(r - rate) < 1e-6)) {
    errors.push({ code: 'INVALID_RATE', params: { rate } });
  }
  if (Math.abs(rate - 0.25) < 1e-6) {
    if (staffStatus === 'штатный') {
      errors.push({ code: 'RATE_025_STAFF_ONLY', params: { staffStatus } });
    }
    if (isHead) {
      errors.push({ code: 'RATE_025_HEAD_FORBIDDEN', params: {} });
    }
  }
  if (extraRate < 0 || extraRate > 1.0 || (extraRate !== 0 && !ALLOWED_RATES.some((r) => Math.abs(r - extraRate) < 1e-6))) {
    errors.push({ code: 'INVALID_EXTRA_RATE', params: { extraRate } });
  }
  if (rate + extraRate > maxRateCap + 1e-6) {
    errors.push({ code: 'RATE_SUM_EXCEEDS_CAP', params: { total: round2(rate + extraRate), cap: maxRateCap } });
  }
  return {
    ok: errors.length === 0,
    errors,
  };
}

function computeNorm(teacher, settings = DEFAULT_SETTINGS) {
  const baseNorm = Number(settings.baseNorm ?? 680);
  const minPct = Number(settings.minPct ?? 0.9);
  const maxPct = Number(settings.maxPct ?? 1.05);
  const maxRateCap = Number(settings.maxRateCap ?? 1.5);
  const headRate = Number(settings.headRate ?? 0.4);

  const isHead = Boolean(teacher.is_head);
  const effectiveRate = isHead ? headRate : Number(teacher.rate ?? 1.0);
  const extraRate = Number(teacher.extra_rate ?? 0);
  const reduction = Number(teacher.reduction_hours ?? 0);

  let norm;
  if (teacher.norm_override !== null && teacher.norm_override !== undefined && teacher.norm_override !== '') {
    norm = Number(teacher.norm_override);
  } else {
    norm = Math.max(0, baseNorm * effectiveRate + baseNorm * extraRate - reduction);
  }

  let min;
  if (teacher.min_override !== null && teacher.min_override !== undefined && teacher.min_override !== '') {
    min = Number(teacher.min_override);
  } else {
    min = norm * minPct;
  }

  let max;
  const hardCap = baseNorm * maxRateCap;
  if (teacher.max_override !== null && teacher.max_override !== undefined && teacher.max_override !== '') {
    max = Math.min(Number(teacher.max_override), hardCap);
  } else {
    max = Math.min(norm * maxPct, hardCap);
  }

  return {
    norm: round2(norm),
    min: round2(min),
    max: round2(max),
    effectiveRate: round2(effectiveRate + extraRate),
  };
}

module.exports = {
  ALLOWED_RATES,
  round2,
  validateTeacherRate,
  computeNorm,
};
