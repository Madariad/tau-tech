'use strict';

const { computeNorm, round2 } = require('../norms');

function parseJsonArr(val, fallback = []) {
  if (Array.isArray(val)) return val;
  if (typeof val === 'string') {
    try {
      const parsed = JSON.parse(val);
      return Array.isArray(parsed) ? parsed : fallback;
    } catch (_) {
      return fallback;
    }
  }
  return fallback;
}

function normStr(s) {
  return String(s || '').normalize('NFC').toLowerCase().trim();
}

function hasAcademicDegree(teacher) {
  const d = normStr(teacher.degree);
  if (!d || d === '-' || d === 'нет' || d === 'без степени') return false;
  return d.includes('phd') || d.includes('доктор') || d.includes('кандидат') || d.includes('д.т.н') || d.includes('к.т.н') || d.includes('к.ф.-м') || d.includes('д.ф.-м');
}

function hasUnknownDegree(teacher) {
  const d = normStr(teacher.degree);
  return !d || d === '-' || d === 'нет данных' || d === 'unknown';
}

function hasAcademicTitle(teacher) {
  const t = normStr(teacher.title);
  if (!t || t === '-' || t === 'нет') return false;
  return t.includes('доцент') || t.includes('профессор') || t.includes('ассоц');
}

function hasAcademicPosition(teacher) {
  const p = normStr(teacher.position);
  if (!p || p === '-') return false;
  return p.includes('доцент') || p.includes('профессор') || p.includes('ассоц');
}

function isLectureQualified(teacher, settings) {
  if ((settings.lectureRule || 'degree_or_title') === 'any') {
    return { qualified: true, unknownDegree: false };
  }
  if (hasAcademicDegree(teacher) || hasAcademicTitle(teacher) || hasAcademicPosition(teacher)) {
    return { qualified: true, unknownDegree: false };
  }
  if (hasUnknownDegree(teacher)) {
    return { qualified: false, unknownDegree: true };
  }
  return { qualified: false, unknownDegree: false };
}

function checkHard(teacher, unit, ctx = {}) {
  const settings = ctx.settings || {};
  const comp = ctx.competence ?? (ctx.competenceMap ? ctx.competenceMap.get(`${teacher.id}:${unit.discipline_id}`) : null);
  const load = ctx.teacherLoad || { total: 0, sem1: 0, sem2: 0 };
  const normInfo = ctx.normInfo || computeNorm(teacher, settings);

  const fails = [];
  const warns = [];
  const warnCodes = new Set();
  const addWarn = (code, params = {}) => {
    if (!warnCodes.has(code)) {
      warnCodes.add(code);
      warns.push({ code, params });
    }
  };

  if (teacher.active === 0 || teacher.active === false) {
    fails.push({ code: 'INACTIVE', params: {} });
  }

  const unavail = parseJsonArr(teacher.unavailable_semesters, []);
  if (unavail.map(Number).includes(Number(unit.semester))) {
    fails.push({ code: 'UNAVAILABLE', params: { semester: Number(unit.semester) } });
  }

  if (unit.locked && unit.locked_teacher_id && Number(unit.locked_teacher_id) !== Number(teacher.id)) {
    fails.push({ code: 'PINNED_OTHER', params: { teacherId: unit.locked_teacher_id } });
  }

  const isGeneric = Boolean(unit.generic);
  const kind = unit.kind || (unit.part === 'L' ? 'lecture' : 'practice');
  const compStatus = comp ? (comp[kind] || 'unknown') : 'unknown';

  if (!isGeneric) {
    if (!comp || compStatus === 'unknown') {
      if ((settings.noDataPolicy || 'forbid') === 'forbid') {
        fails.push({ code: 'NO_COMPETENCE', params: { kind } });
      }
    } else if (compStatus === 'forbidden') {
      fails.push({ code: 'FORBIDDEN', params: { kind } });
    } else if (compStatus === 'approval' && settings.approvalIsWarning !== false) {
      addWarn('APPROVAL_NEEDED', { kind });
    }
  }

  const teacherLangs = parseJsonArr(teacher.languages, ['RU']).map((x) => String(x).toUpperCase().trim());
  const unitLang = unit.lang ? String(unit.lang).toUpperCase().trim() : '';
  if (unitLang && ['KZ', 'RU', 'EN'].includes(unitLang) && !teacherLangs.includes(unitLang)) {
    fails.push({ code: 'LANG', params: { lang: unitLang } });
  }
  const reqLang = unit.lang_required ? String(unit.lang_required).toUpperCase().trim() : '';
  if (reqLang && !teacherLangs.includes(reqLang)) {
    fails.push({ code: 'LANG', params: { lang: reqLang } });
  }

  const teacherLevels = parseJsonArr(teacher.levels, ['bachelor']).map((x) => String(x).toLowerCase().trim());
  const unitLevel = String(unit.level || 'bachelor').toLowerCase().trim();
  if (!teacherLevels.includes(unitLevel)) {
    fails.push({ code: 'LEVEL', params: { level: unitLevel } });
  } else if (!isGeneric && comp) {
    if (unitLevel === 'master' && !comp.level_master) {
      fails.push({ code: 'LEVEL', params: { level: 'master' } });
    }
    if (unitLevel === 'doctoral' && !comp.level_doctoral) {
      fails.push({ code: 'LEVEL', params: { level: 'doctoral' } });
    }
  }

  const allowedKinds = parseJsonArr(teacher.allowed_kinds, ['lecture', 'practice', 'lab', 'other']).map((x) => String(x).toLowerCase().trim());
  if (!allowedKinds.includes(kind)) {
    fails.push({ code: 'KIND_NOT_ALLOWED', params: { kind } });
  }

  const unknownDegreePolicy = settings.unknownDegreePolicy || 'warn';
  if (unit.part === 'L' || kind === 'lecture') {
    const lec = isLectureQualified(teacher, settings);
    if (!lec.qualified) {
      if (lec.unknownDegree && unknownDegreePolicy === 'warn') {
        addWarn('DEGREE_UNKNOWN', {});
      } else {
        fails.push({ code: 'LECTURE_RULE', params: {} });
      }
    }
  }

  if (settings.masterRequiresDegree !== false && (unitLevel === 'master' || unitLevel === 'doctoral' || unit.has_master_doctoral_supervision)) {
    if (!hasAcademicDegree(teacher)) {
      if (hasUnknownDegree(teacher) && unknownDegreePolicy === 'warn') {
        addWarn('DEGREE_UNKNOWN', {});
      } else {
        fails.push({ code: 'MASTER_DEGREE', params: { level: unitLevel } });
      }
    }
  }

  const hours = Number(unit.hours || 0);
  const afterTotal = Number(load.total || 0) + hours;
  if (afterTotal > normInfo.max + 0.01) {
    fails.push({
      code: 'OVER_MAX',
      params: { over: Math.round((afterTotal - normInfo.max) * 10) / 10 },
    });
  }

  const s1 = Number(load.sem1 || 0) + (Number(unit.semester) === 1 ? hours : 0);
  const s2 = Number(load.sem2 || 0) + (Number(unit.semester) === 2 ? hours : 0);
  const tot = s1 + s2;
  const maxShare = Number(settings.semesterMaxShare ?? 0.75);
  if (normInfo.norm > 0 && tot > 0.3 * normInfo.norm) {
    const share = Math.max(s1, s2) / tot;
    if (share > maxShare + 1e-6) {
      addWarn('SEMESTER_IMBALANCE', { share: Math.round(share * 100), sem1: round2(s1), sem2: round2(s2) });
    }
  }

  return {
    ok: fails.length === 0,
    fails,
    warns,
  };
}

module.exports = {
  parseJsonArr,
  hasAcademicDegree,
  hasUnknownDegree,
  hasAcademicTitle,
  hasAcademicPosition,
  isLectureQualified,
  checkHard,
};
