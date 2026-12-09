'use strict';

const { computeNorm, round2 } = require('../norms');
const { checkHard, parseJsonArr, hasUnknownDegree } = require('./rules');

function runControls({ loadRows = [], units = [], assignments = [], teachers = [], competence = [], settings = {} }) {
  const items = [];
  const teacherMap = new Map(teachers.map((t) => [Number(t.id), t]));
  const compMap = new Map(competence.map((c) => [`${c.teacher_id}:${c.discipline_id}`, c]));
  const assignByUnit = new Map();
  for (const a of assignments) {
    assignByUnit.set(a.unit_key, a);
  }

  const normMap = new Map();
  const loadMap = new Map();
  for (const t of teachers) {
    const tid = Number(t.id);
    normMap.set(tid, computeNorm(t, settings));
    loadMap.set(tid, { sem1: 0, sem2: 0, total: 0 });
  }

  // 1. Check row hours integrity and duplicate load rows
  let sourceHours = 0;
  const dupBuckets = new Map();

  for (const r of loadRows) {
    const hTotal = round2(Number(r.h_total || 0));
    const srcTotal = round2(Number(r.src_total || 0));
    sourceHours = round2(sourceHours + hTotal);

    const hourFields = [
      r.h_lecture, r.h_practice, r.h_studio, r.h_lab, r.h_office,
      r.h_exam, r.h_prereq, r.h_written, r.h_coursework, r.h_practice_lead,
      r.h_diploma, r.h_review, r.h_master, r.h_doctoral, r.h_commission,
    ];
    const hasNeg = hourFields.some((v) => Number(v || 0) < 0);
    if (hasNeg || (srcTotal > 0 && Math.abs(hTotal - srcTotal) > 0.05)) {
      items.push({
        code: 'BAD_HOURS',
        severity: 'error',
        params: { row: r.src_row || r.id, hTotal, srcTotal, discipline: r.discipline_name || '' },
        refs: { load_row_id: r.id },
      });
    }

    if (Number(r.h_lecture || 0) > 0) {
      const kL = `${r.discipline_id}:${r.group_code}:${r.semester}:L`;
      if (!dupBuckets.has(kL)) dupBuckets.set(kL, []);
      dupBuckets.get(kL).push(r);
    }
    const pHours = round2(hTotal - Number(r.h_lecture || 0));
    if (pHours > 0) {
      const kP = `${r.discipline_id}:${r.group_code}:${r.semester}:P`;
      if (!dupBuckets.has(kP)) dupBuckets.set(kP, []);
      dupBuckets.get(kP).push(r);
    }
  }

  for (const [k, rows] of dupBuckets.entries()) {
    if (rows.length > 1) {
      items.push({
        code: 'DUP_LOAD',
        severity: 'warning',
        params: {
          discipline: rows[0].discipline_name || '',
          group: rows[0].group_code || '',
          semester: rows[0].semester,
          count: rows.length,
        },
        refs: { load_row_ids: rows.map((x) => x.id), key: k },
      });
    }
  }

  // 2. Check multi-teacher assignment inside a single section (from raw assignment rows if passed)
  const sectionTeachers = new Map();
  for (const a of assignments) {
    if (String(a.unit_key).startsWith('S') && a.teacher_id) {
      if (!sectionTeachers.has(a.unit_key)) sectionTeachers.set(a.unit_key, new Set());
      sectionTeachers.get(a.unit_key).add(Number(a.teacher_id));
    }
  }
  for (const [unitKey, tSet] of sectionTeachers.entries()) {
    if (tSet.size > 1) {
      items.push({
        code: 'MULTI_TEACHER',
        severity: 'error',
        params: { unitKey, count: tSet.size },
        refs: { unit_key: unitKey },
      });
    }
  }

  // 3. Evaluate unit assignments and accumulate loads
  let assignedHours = 0;
  let unassignedHours = 0;

  // For checkHard per unit, compute teacher loads incrementally OR compute total load first and subtract current unit when checking
  for (const u of units) {
    const a = assignByUnit.get(u.unit_key);
    const tid = a?.teacher_id ? Number(a.teacher_id) : null;
    if (tid && loadMap.has(tid)) {
      const l = loadMap.get(tid);
      if (Number(u.semester) === 1) l.sem1 = round2(l.sem1 + u.hours);
      else l.sem2 = round2(l.sem2 + u.hours);
      l.total = round2(l.sem1 + l.sem2);
      assignedHours = round2(assignedHours + u.hours);
    } else {
      unassignedHours = round2(unassignedHours + u.hours);
    }

    if (u.oversize) {
      items.push({
        code: 'SECTION_SIZE',
        severity: 'warning',
        params: {
          discipline: u.discipline_name || '',
          group: u.group_code || '',
          students: u.students,
          max: Number(settings.maxSectionSize ?? 36),
        },
        refs: { unit_key: u.unit_key },
      });
    }
  }

  for (const u of units) {
    const a = assignByUnit.get(u.unit_key);
    const tid = a?.teacher_id ? Number(a.teacher_id) : null;
    if (!tid) {
      let expl = a?.explanation;
      if (typeof expl === 'string') {
        try { expl = JSON.parse(expl); } catch (_) { expl = null; }
      }
      const noCand = expl?.reasonsSummary && expl.reasonsSummary.length > 0;
      items.push({
        code: 'UNASSIGNED',
        severity: 'warning',
        params: {
          discipline: u.discipline_name || '',
          group: u.group_code || '',
          hours: u.hours,
          semester: u.semester,
        },
        refs: { unit_key: u.unit_key },
      });
      if (noCand) {
        items.push({
          code: 'NO_CANDIDATE',
          severity: 'warning',
          params: {
            discipline: u.discipline_name || '',
            group: u.group_code || '',
            hours: u.hours,
          },
          refs: { unit_key: u.unit_key },
        });
      }
      continue;
    }

    const t = teacherMap.get(tid);
    if (!t) continue;
    const totalLoad = loadMap.get(tid);
    const loadBefore = {
      sem1: Number(u.semester) === 1 ? round2(totalLoad.sem1 - u.hours) : totalLoad.sem1,
      sem2: Number(u.semester) === 2 ? round2(totalLoad.sem2 - u.hours) : totalLoad.sem2,
      total: round2(totalLoad.total - u.hours),
    };
    const comp = compMap.get(`${tid}:${u.discipline_id}`) || null;
    const chk = checkHard(t, u, {
      settings,
      competence: comp,
      teacherLoad: loadBefore,
      normInfo: normMap.get(tid),
    });

    for (const f of chk.fails) {
      if (f.code === 'OVER_MAX') continue; // reported per teacher below
      if (f.code === 'LANG') {
        items.push({
          code: 'LANG_MISMATCH',
          severity: 'error',
          params: {
            teacher: t.full_name,
            discipline: u.discipline_name || '',
            lang: f.params.lang,
          },
          refs: { unit_key: u.unit_key, teacher_id: tid },
        });
      } else {
        items.push({
          code: 'NO_QUAL',
          severity: 'error',
          params: {
            teacher: t.full_name,
            discipline: u.discipline_name || '',
            reasonCode: f.code,
            hasComment: Boolean(a?.comment && String(a.comment).trim()),
          },
          refs: { unit_key: u.unit_key, teacher_id: tid, reason: f },
        });
      }
    }

    for (const w of chk.warns) {
      if (w.code === 'APPROVAL_NEEDED') {
        items.push({
          code: 'APPROVAL_NEEDED',
          severity: 'warning',
          params: { teacher: t.full_name, discipline: u.discipline_name || '' },
          refs: { unit_key: u.unit_key, teacher_id: tid },
        });
      }
    }
  }

  // 4. Per-teacher checks: overload, underload, semester imbalance, missing data
  const maxShare = Number(settings.semesterMaxShare ?? 0.75);
  for (const t of teachers) {
    if (t.active === 0 || t.active === false) continue;
    const tid = Number(t.id);
    const load = loadMap.get(tid) || { sem1: 0, sem2: 0, total: 0 };
    const normInfo = normMap.get(tid);

    if (load.total > normInfo.max + 0.01) {
      items.push({
        code: 'OVERLOAD',
        severity: 'error',
        params: {
          teacher: t.full_name,
          total: load.total,
          max: normInfo.max,
          over: round2(load.total - normInfo.max),
        },
        refs: { teacher_id: tid },
      });
    } else if (load.total < normInfo.min - 0.01) {
      items.push({
        code: 'UNDERLOAD',
        severity: 'warning',
        params: {
          teacher: t.full_name,
          total: load.total,
          min: normInfo.min,
          short: round2(normInfo.min - load.total),
        },
        refs: { teacher_id: tid },
      });
    }

    if (load.total > 0 && normInfo.norm > 0 && load.total > 0.3 * normInfo.norm) {
      const share = Math.max(load.sem1, load.sem2) / load.total;
      if (load.sem1 === 0 || load.sem2 === 0 || share > maxShare + 1e-6) {
        items.push({
          code: 'SEMESTER_IMBALANCE',
          severity: 'warning',
          params: {
            teacher: t.full_name,
            sem1: load.sem1,
            sem2: load.sem2,
            share: Math.round(share * 100),
          },
          refs: { teacher_id: tid },
        });
      }
    }

    const langs = parseJsonArr(t.languages, []);
    const missing = [];
    if (hasUnknownDegree(t)) missing.push('degree');
    if (langs.length === 0) missing.push('languages');
    if (!t.rate && !t.is_head) missing.push('rate');
    if (!t.position || t.position === '-') missing.push('position');
    if (missing.length > 0) {
      items.push({
        code: 'TEACHER_DATA',
        severity: 'warning',
        params: { teacher: t.full_name, fields: missing.join(', ') },
        refs: { teacher_id: tid },
      });
    }
  }

  // 5. Control equality
  const eqOk = Math.abs(sourceHours - assignedHours - unassignedHours) < 0.05;
  if (!eqOk) {
    items.push({
      code: 'SOURCE_MISMATCH',
      severity: 'error',
      params: { source: sourceHours, assigned: assignedHours, unassigned: unassignedHours },
      refs: {},
    });
  }

  const allowSubmitUnassigned = settings.allowSubmitWithUnassigned !== false;
  const blockingItems = items.filter((it) => {
    if (it.code === 'OVERLOAD' || it.code === 'LANG_MISMATCH' || it.code === 'MULTI_TEACHER' || it.code === 'SOURCE_MISMATCH' || it.code === 'BAD_HOURS') {
      return true;
    }
    if (it.code === 'NO_QUAL' && !it.params.hasComment) return true;
    if (it.code === 'UNASSIGNED' && !allowSubmitUnassigned) return true;
    return false;
  });

  return {
    items,
    counts: {
      error: items.filter((i) => i.severity === 'error').length,
      warning: items.filter((i) => i.severity === 'warning').length,
      blocking: blockingItems.length,
    },
    blocking: blockingItems.length > 0,
    equality: {
      source: sourceHours,
      assigned: assignedHours,
      unassigned: unassignedHours,
      ok: eqOk,
    },
    teacherLoads: Object.fromEntries(loadMap.entries()),
  };
}

module.exports = {
  runControls,
};
