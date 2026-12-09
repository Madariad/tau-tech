'use strict';

const { computeNorm } = require('../norms');
const { parseJsonArr, hasAcademicDegree, hasAcademicTitle, hasAcademicPosition } = require('./rules');

function normArea(s) {
  return String(s || '').normalize('NFC').toLowerCase().trim();
}

function normalizeWeights(weights = {}) {
  const raw = {
    profile: Number(weights.profile ?? 30),
    education: Number(weights.education ?? 20),
    degree: Number(weights.degree ?? 15),
    experience: Number(weights.experience ?? 15),
    norm: Number(weights.norm ?? 15),
    continuity: Number(weights.continuity ?? 5),
  };
  const sum = Object.values(raw).reduce((a, b) => a + (b > 0 ? b : 0), 0);
  if (sum <= 0) {
    return { profile: 1 / 6, education: 1 / 6, degree: 1 / 6, experience: 1 / 6, norm: 1 / 6, continuity: 1 / 6 };
  }
  return {
    profile: Math.max(0, raw.profile) / sum,
    education: Math.max(0, raw.education) / sum,
    degree: Math.max(0, raw.degree) / sum,
    experience: Math.max(0, raw.experience) / sum,
    norm: Math.max(0, raw.norm) / sum,
    continuity: Math.max(0, raw.continuity) / sum,
  };
}

function degreeRank(teacher) {
  const deg = normArea(teacher.degree);
  const tit = normArea(teacher.title);
  const pos = normArea(teacher.position);
  if (deg.includes('доктор') || tit.includes('профессор') || pos.includes('профессор')) return 1.0;
  if (deg.includes('кандидат') || deg.includes('phd') || tit.includes('доцент') || tit.includes('ассоц') || pos.includes('доцент') || pos.includes('ассоц')) return 0.8;
  if (deg.includes('магистр')) return 0.5;
  return 0.3;
}

function score(teacher, unit, ctx = {}) {
  const settings = ctx.settings || {};
  const w = normalizeWeights(settings.weights);
  const comp = ctx.competence ?? (ctx.competenceMap ? ctx.competenceMap.get(`${teacher.id}:${unit.discipline_id}`) : null);
  const load = ctx.teacherLoad || { total: 0, sem1: 0, sem2: 0 };
  const normInfo = ctx.normInfo || computeNorm(teacher, settings);

  const kind = unit.kind || (unit.part === 'L' ? 'lecture' : 'practice');
  const isGeneric = Boolean(unit.generic);

  let statusFactor;
  if (isGeneric) {
    statusFactor = 0.7;
  } else {
    const st = comp ? comp[kind] : 'unknown';
    statusFactor = ({ priority: 1.0, allowed: 0.8, approval: 0.5, forbidden: 0, unknown: 0.3 })[st] ?? 0.3;
  }
  const priorityFactor = ({ high: 1.0, mid: 0.85, low: 0.7 })[comp?.priority || 'mid'] ?? 0.85;
  const profilePart = statusFactor * priorityFactor;

  const tAreas = parseJsonArr(teacher.profile_areas, []).map(normArea).filter(Boolean);
  const dArea = normArea(unit.area);
  let educationPart = 0.5;
  if (tAreas.length > 0 && dArea) {
    const matched = tAreas.some((a) => a === dArea || dArea.includes(a) || a.includes(dArea));
    educationPart = matched ? 1.0 : 0.2;
  }

  const rank = degreeRank(teacher);
  const profileMatchFactor = (comp || isGeneric) ? 1.0 : 0.5;
  const degreePart = rank * profileMatchFactor;

  const expYears = Number(comp?.experience_years || 0);
  const taughtBefore = Boolean(comp?.taught_before);
  const experiencePart = taughtBefore ? 1.0 : Math.min(1.0, expYears / 5);

  const n = normInfo.norm > 0 ? normInfo.norm : 1;
  const hours = Number(unit.hours || 0);
  const fill = (Number(load.total || 0) + hours) / n;
  let normPart = fill <= 1 ? (1 - 0.5 * fill) : Math.max(0, 0.5 - 2 * (fill - 1));
  const s1 = Number(load.sem1 || 0) + (Number(unit.semester) === 1 ? hours : 0);
  const s2 = Number(load.sem2 || 0) + (Number(unit.semester) === 2 ? hours : 0);
  const totAfter = s1 + s2;
  if (totAfter > 0.3 * n && Math.max(s1, s2) / totAfter > Number(settings.semesterMaxShare ?? 0.75)) {
    normPart *= 0.5;
  }

  const continuityPart = taughtBefore ? 1.0 : 0.0;

  let bonus = 0;
  const groupKey = `${unit.discipline_id}:${unit.semester}:${unit.lang || ''}`;
  const groupOwners = ctx.groupOwnersMap ? ctx.groupOwnersMap.get(groupKey) : null;
  if (groupOwners && groupOwners.has(Number(teacher.id))) {
    bonus += Number(settings.integrityBonus ?? 0.05);
  }
  const discOwners = ctx.disciplineOwnersMap ? ctx.disciplineOwnersMap.get(Number(unit.discipline_id)) : null;
  const maxPerDisc = Number(settings.maxTeachersPerDiscipline ?? 3);
  if (discOwners && discOwners.size >= maxPerDisc && !discOwners.has(Number(teacher.id))) {
    bonus -= 0.05;
  }

  const weighted =
    w.profile * profilePart +
    w.education * educationPart +
    w.degree * degreePart +
    w.experience * experiencePart +
    w.norm * normPart +
    w.continuity * continuityPart;

  const total = Math.max(0, Math.round((weighted + bonus) * 10000) / 10000);

  return {
    total,
    parts: {
      profile: Math.round(profilePart * 1000) / 1000,
      education: Math.round(educationPart * 1000) / 1000,
      degree: Math.round(degreePart * 1000) / 1000,
      experience: Math.round(experiencePart * 1000) / 1000,
      norm: Math.round(normPart * 1000) / 1000,
      continuity: Math.round(continuityPart * 1000) / 1000,
    },
    bonus: Math.round(bonus * 10000) / 10000,
  };
}

module.exports = {
  normalizeWeights,
  degreeRank,
  score,
};
