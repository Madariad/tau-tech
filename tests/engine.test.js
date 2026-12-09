'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { DEFAULT_SETTINGS } = require('../server/settings');
const { computeNorm } = require('../server/norms');
const { checkHard } = require('../server/engine/rules');
const { normalizeWeights, score } = require('../server/engine/score');
const { buildUnits } = require('../server/engine/sections');
const { allocate } = require('../server/engine/allocate');
const { runControls } = require('../server/engine/controls');

function makeTeacher(overrides = {}) {
  return {
    id: 1,
    full_name: 'Иванов И.И.',
    position: 'Профессор',
    degree: 'доктор наук',
    title: 'профессор',
    staff_status: 'штатный',
    rate: 1.0,
    extra_rate: 0,
    is_head: 0,
    profile_areas: ['информатика'],
    languages: ['RU', 'KZ'],
    levels: ['bachelor', 'master', 'doctoral'],
    allowed_kinds: ['lecture', 'practice', 'lab', 'other'],
    unavailable_semesters: [],
    reduction_hours: 0,
    active: 1,
    ...overrides,
  };
}

function makeUnit(overrides = {}) {
  return {
    unit_key: 'R1:L',
    part: 'L',
    kind: 'lecture',
    load_row_id: 1,
    row_ids: [1],
    discipline_id: 10,
    discipline_name: 'Базы данных',
    area: 'информатика',
    generic: false,
    semester: 1,
    level: 'bachelor',
    lang: 'RU',
    lang_required: null,
    course: 2,
    group_code: 'ИС-24-2',
    students: 25,
    hours: 30,
    has_master_doctoral_supervision: false,
    locked: false,
    locked_teacher_id: null,
    ...overrides,
  };
}

function makeComp(overrides = {}) {
  return {
    teacher_id: 1,
    discipline_id: 10,
    lecture: 'priority',
    practice: 'allowed',
    lab: 'allowed',
    other: 'allowed',
    level_master: 1,
    level_doctoral: 1,
    priority: 'high',
    experience_years: 5,
    taught_before: 1,
    ...overrides,
  };
}

test('1. Professor gets a profile master lecture', () => {
  const prof = makeTeacher({ id: 1, degree: 'доктор наук', title: 'профессор' });
  const unit = makeUnit({ level: 'master', part: 'L', kind: 'lecture', hours: 30 });
  const comp = makeComp({ teacher_id: 1, level_master: 1, lecture: 'priority' });
  const res = allocate({ units: [unit], teachers: [prof], competence: [comp], settings: DEFAULT_SETTINGS });
  assert.equal(res.assignments[0].teacher_id, 1);
  assert.ok(res.assignments[0].explanation.reasons.some((r) => r.code === 'HAS_DEGREE'));
});

test('2. Teacher without academic degree (master) gets practicals but not lecture (LECTURE_RULE)', () => {
  const t = makeTeacher({ id: 2, position: 'Преподаватель', degree: 'магистр', title: '-' });
  const comp = makeComp({ teacher_id: 2, lecture: 'allowed', practice: 'allowed' });
  const lecUnit = makeUnit({ unit_key: 'R1:L', part: 'L', kind: 'lecture' });
  const pracUnit = makeUnit({ unit_key: 'R1:P', part: 'P', kind: 'practice' });

  const chkL = checkHard(t, lecUnit, { settings: DEFAULT_SETTINGS, competence: comp });
  assert.equal(chkL.ok, false);
  assert.ok(chkL.fails.some((f) => f.code === 'LECTURE_RULE'));

  const chkP = checkHard(t, pracUnit, { settings: DEFAULT_SETTINGS, competence: comp });
  assert.equal(chkP.ok, true);
});

test('3. Forbidden non-profile discipline produces FORBIDDEN', () => {
  const t = makeTeacher({ id: 3 });
  const unit = makeUnit({ part: 'P', kind: 'practice' });
  const comp = makeComp({ teacher_id: 3, practice: 'forbidden' });
  const chk = checkHard(t, unit, { settings: DEFAULT_SETTINGS, competence: comp });
  assert.equal(chk.ok, false);
  assert.ok(chk.fails.some((f) => f.code === 'FORBIDDEN'));
});

test('4. Language mismatch produces LANG fail', () => {
  const t = makeTeacher({ id: 4, languages: ['RU'] });
  const unit = makeUnit({ lang: 'KZ' });
  const comp = makeComp({ teacher_id: 4 });
  const chk = checkHard(t, unit, { settings: DEFAULT_SETTINGS, competence: comp });
  assert.equal(chk.ok, false);
  assert.deepEqual(chk.fails.find((f) => f.code === 'LANG'), { code: 'LANG', params: { lang: 'KZ' } });
});

test('5. Over max load produces OVER_MAX with accurate over hours', () => {
  const t = makeTeacher({ id: 5, rate: 1.0 }); // max = 714
  const unit = makeUnit({ hours: 50 });
  const comp = makeComp({ teacher_id: 5 });
  const chk = checkHard(t, unit, {
    settings: DEFAULT_SETTINGS,
    competence: comp,
    teacherLoad: { sem1: 700, sem2: 0, total: 700 },
  });
  assert.equal(chk.ok, false);
  assert.deepEqual(chk.fails.find((f) => f.code === 'OVER_MAX'), { code: 'OVER_MAX', params: { over: 36 } });
});

test('6. 0.5-rate teacher norm is half and respected in allocation', () => {
  const t = makeTeacher({ id: 6, rate: 0.5 }); // norm = 340, max = 357
  const norm = computeNorm(t, DEFAULT_SETTINGS);
  assert.equal(norm.norm, 340);
  assert.equal(norm.max, 357);

  const units = [
    makeUnit({ unit_key: 'R1:P', part: 'P', kind: 'practice', hours: 200, semester: 1 }),
    makeUnit({ unit_key: 'R2:P', part: 'P', kind: 'practice', hours: 200, semester: 2 }),
  ];
  const comp = makeComp({ teacher_id: 6 });
  const res = allocate({ units, teachers: [t], competence: [comp], settings: DEFAULT_SETTINGS });
  const assignedHours = res.assignments.filter((a) => a.teacher_id === 6).reduce((s, a) => s + a.unit.hours, 0);
  assert.equal(assignedHours, 200);
  assert.ok(res.assignments.some((a) => a.teacher_id === null));
});

test('7. Locked unit is untouched by re-allocation', () => {
  const t1 = makeTeacher({ id: 1, full_name: 'Первый' });
  const t2 = makeTeacher({ id: 2, full_name: 'Второй' });
  const lockedUnit = makeUnit({
    unit_key: 'R1:P',
    part: 'P',
    kind: 'practice',
    hours: 30,
    locked: true,
    locked_teacher_id: 2,
    existing_teacher_id: 2,
    existing_source: 'manual',
  });
  const freeUnit = makeUnit({ unit_key: 'R2:P', part: 'P', kind: 'practice', hours: 30 });
  const comps = [makeComp({ teacher_id: 1, priority: 'high' }), makeComp({ teacher_id: 2, priority: 'low' })];
  const res = allocate({ units: [lockedUnit, freeUnit], teachers: [t1, t2], competence: comps, settings: DEFAULT_SETTINGS, onlyUnlocked: true });
  const a1 = res.assignments.find((a) => a.unit_key === 'R1:P');
  assert.equal(a1.teacher_id, 2);
  assert.equal(a1.locked, true);
});

test('8. Unavailable in semester 2 produces UNAVAILABLE fail', () => {
  const t = makeTeacher({ id: 8, unavailable_semesters: [2] });
  const unit = makeUnit({ semester: 2 });
  const comp = makeComp({ teacher_id: 8 });
  const chk = checkHard(t, unit, { settings: DEFAULT_SETTINGS, competence: comp });
  assert.equal(chk.ok, false);
  assert.deepEqual(chk.fails.find((f) => f.code === 'UNAVAILABLE'), { code: 'UNAVAILABLE', params: { semester: 2 } });
});

test('9. No suitable teacher leaves unit unassigned with reasonsSummary', () => {
  const t = makeTeacher({ id: 9, languages: ['RU'] });
  const unit = makeUnit({ lang: 'EN', lang_required: 'EN' });
  const comp = makeComp({ teacher_id: 9 });
  const res = allocate({ units: [unit], teachers: [t], competence: [comp], settings: DEFAULT_SETTINGS });
  assert.equal(res.assignments[0].teacher_id, null);
  assert.ok(res.assignments[0].explanation.reasonsSummary.some((r) => r.code === 'LANG'));
});

test('10. After manual reassign control equality still holds', () => {
  const loadRows = [
    { id: 1, discipline_id: 10, discipline_name: 'БД', semester: 1, level: 'bachelor', lang: 'RU', course: 2, group_code: 'ИС-24-2', students: 20, h_lecture: 30, h_practice: 15, h_studio: 0, h_lab: 0, h_office: 0, h_exam: 0, h_prereq: 0, h_written: 0, h_coursework: 0, h_practice_lead: 0, h_diploma: 0, h_review: 0, h_master: 0, h_doctoral: 0, h_commission: 0, h_total: 45, src_total: 45 },
  ];
  const { units } = buildUnits(loadRows, DEFAULT_SETTINGS);
  const t1 = makeTeacher({ id: 1 });
  const comp = makeComp({ teacher_id: 1 });
  // Manually assign L to t1, leave P unassigned
  const assignments = [
    { unit_key: 'R1:L', teacher_id: 1, comment: 'manual' },
    { unit_key: 'R1:P', teacher_id: null, comment: '' },
  ];
  const ctrl = runControls({ loadRows, units, assignments, teachers: [t1], competence: [comp], settings: DEFAULT_SETTINGS });
  assert.equal(ctrl.equality.source, 45);
  assert.equal(ctrl.equality.assigned, 30);
  assert.equal(ctrl.equality.unassigned, 15);
  assert.equal(ctrl.equality.ok, true);
});

test('12. Changing baseNorm updates norm/max and OVER_MAX outcome', () => {
  const t = makeTeacher({ id: 12, rate: 1.0 });
  const unit = makeUnit({ hours: 60 });
  const comp = makeComp({ teacher_id: 12 });
  const load = { sem1: 600, sem2: 0, total: 600 };

  const chk1 = checkHard(t, unit, { settings: { ...DEFAULT_SETTINGS, baseNorm: 680 }, competence: comp, teacherLoad: load });
  assert.equal(chk1.ok, true); // max = 714 >= 660

  const chk2 = checkHard(t, unit, { settings: { ...DEFAULT_SETTINGS, baseNorm: 600 }, competence: comp, teacherLoad: load });
  assert.equal(chk2.ok, false); // max = 630 < 660
  assert.deepEqual(chk2.fails.find((f) => f.code === 'OVER_MAX'), { code: 'OVER_MAX', params: { over: 30 } });
});

test('Section merging never exceeds 36 students and never splits a group', () => {
  const rowBase = {
    discipline_id: 10, discipline_name: 'БД', semester: 1, level: 'bachelor', lang: 'RU', course: 2,
    h_lecture: 0, h_practice: 15, h_studio: 0, h_lab: 0, h_office: 0, h_exam: 3, h_prereq: 0, h_written: 0,
    h_coursework: 0, h_practice_lead: 0, h_diploma: 0, h_review: 0, h_master: 0, h_doctoral: 0, h_commission: 0,
  };
  const rows = [
    { ...rowBase, id: 1, group_code: 'G1', students: 20, h_total: 18, src_total: 18 },
    { ...rowBase, id: 2, group_code: 'G2', students: 15, h_total: 18, src_total: 18 },
    { ...rowBase, id: 3, group_code: 'G3', students: 12, h_total: 18, src_total: 18 },
    { ...rowBase, id: 4, group_code: 'G4-BIG', students: 42, h_total: 18, src_total: 18 },
  ];
  const { units, sections } = buildUnits(rows, DEFAULT_SETTINGS);
  // G1 (20) + G2 (15) = 35 <= 36 -> merged; G3 (12) -> alone; G4-BIG (42) -> alone & oversize
  assert.equal(sections.length, 1);
  assert.equal(sections[0].students, 35);
  const merged = units.find((u) => u.is_section);
  assert.equal(merged.hours, 36); // sum preserved for control equality
  const big = units.find((u) => u.group_code === 'G4-BIG');
  assert.equal(big.oversize, true);
  assert.equal(big.students, 42); // never split
});

test('Weights normalise to sum 1', () => {
  const nw = normalizeWeights({ profile: 60, education: 40, degree: 30, experience: 30, norm: 30, continuity: 10 });
  const sum = Object.values(nw).reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(sum - 1) < 1e-9);
  assert.ok(Math.abs(nw.profile - 0.3) < 1e-9);
});
