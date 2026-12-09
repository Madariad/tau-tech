'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { computeNorm, validateTeacherRate } = require('../server/norms');
const { DEFAULT_SETTINGS } = require('../server/settings');

test('head of department gets 0.4 rate norm', () => {
  const res = computeNorm({ is_head: 1, rate: 1.0, extra_rate: 0, reduction_hours: 0 }, DEFAULT_SETTINGS);
  assert.equal(res.norm, 272);
  assert.equal(res.min, 244.8);
  assert.equal(res.max, 285.6);
});

test('rate 1 + extra 0.5 capped at 1.5 * baseNorm', () => {
  const res = computeNorm({ is_head: 0, rate: 1.0, extra_rate: 0.5, reduction_hours: 0 }, DEFAULT_SETTINGS);
  assert.equal(res.norm, 1020);
  assert.equal(res.max, 1020); // 1020 * 1.05 = 1071, capped at 1.5 * 680 = 1020
});

test('reduction hours subtract from norm', () => {
  const res = computeNorm({ is_head: 0, rate: 1.0, extra_rate: 0, reduction_hours: 100 }, DEFAULT_SETTINGS);
  assert.equal(res.norm, 580);
  assert.equal(res.min, 522);
  assert.equal(res.max, 609);
});

test('rate validation enforces 0.25 rules and 1.5 cap', () => {
  assert.equal(validateTeacherRate({ rate: 0.25, staff_status: 'штатный', is_head: 0 }, DEFAULT_SETTINGS).ok, false);
  assert.equal(validateTeacherRate({ rate: 0.25, staff_status: 'совместитель', is_head: 1 }, DEFAULT_SETTINGS).ok, false);
  assert.equal(validateTeacherRate({ rate: 0.25, staff_status: 'почасовик', is_head: 0 }, DEFAULT_SETTINGS).ok, true);
  assert.equal(validateTeacherRate({ rate: 0.25, staff_status: 'совместитель', is_head: 0 }, DEFAULT_SETTINGS).ok, true);
  assert.equal(validateTeacherRate({ rate: 1.25, extra_rate: 0.5, staff_status: 'штатный', is_head: 0 }, DEFAULT_SETTINGS).ok, false);
  assert.equal(validateTeacherRate({ rate: 1.0, extra_rate: 0.5, staff_status: 'штатный', is_head: 0 }, DEFAULT_SETTINGS).ok, true);
});
