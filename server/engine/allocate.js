'use strict';

const { computeNorm, round2 } = require('../norms');
const { checkHard } = require('./rules');
const { score } = require('./score');

function buildPositiveReasons(teacher, unit, comp, loadBefore, normInfo, checkRes) {
  const reasons = [];
  const kind = unit.kind || (unit.part === 'L' ? 'lecture' : 'practice');

  if (unit.generic) {
    reasons.push({ code: 'GENERIC_UNIT', params: {} });
  } else if (comp) {
    reasons.push({ code: 'PROFILE_MATCH', params: { status: comp[kind] || 'allowed' } });
  }

  if (teacher.degree && teacher.degree !== '-' && teacher.degree !== 'нет') {
    reasons.push({ code: 'HAS_DEGREE', params: { degree: teacher.degree } });
  } else if (teacher.title && teacher.title !== '-' && teacher.title !== 'нет') {
    reasons.push({ code: 'HAS_TITLE', params: { title: teacher.title } });
  }

  if (comp && (comp.taught_before || Number(comp.experience_years || 0) > 0)) {
    reasons.push({ code: 'EXPERIENCE', params: { years: Number(comp.experience_years || 1) } });
  }

  if (unit.lang) {
    reasons.push({ code: 'LANG_OK', params: { lang: unit.lang_required || unit.lang } });
  }

  const afterTotal = round2(loadBefore.total + unit.hours);
  if (loadBefore.total < normInfo.min) {
    reasons.push({ code: 'UNDERLOAD', params: { left: round2(normInfo.min - loadBefore.total) } });
  }
  if (afterTotal <= normInfo.norm + 0.01) {
    reasons.push({ code: 'WITHIN_NORM', params: { after: afterTotal, norm: normInfo.norm } });
  } else if (afterTotal <= normInfo.max + 0.01) {
    reasons.push({ code: 'WITHIN_MAX', params: { after: afterTotal, max: normInfo.max } });
  }

  if (checkRes && checkRes.warns) {
    for (const w of checkRes.warns) {
      reasons.push({ code: w.code, params: w.params, isWarn: true });
    }
  }
  return reasons;
}

function summarizeRejections(rejectionMap) {
  const summary = [];
  for (const [code, entry] of rejectionMap.entries()) {
    summary.push({
      code,
      count: entry.count,
      examples: entry.examples.slice(0, 3),
    });
  }
  summary.sort((a, b) => b.count - a.count);
  return summary;
}

function allocate({ units, teachers, competence = [], settings = {}, onlyUnlocked = true }) {
  const startedMs = Date.now();
  const startedAt = new Date(startedMs).toISOString();

  const teacherMap = new Map();
  const normMap = new Map();
  const loadMap = new Map();
  for (const t of teachers) {
    teacherMap.set(Number(t.id), t);
    normMap.set(Number(t.id), computeNorm(t, settings));
    loadMap.set(Number(t.id), { sem1: 0, sem2: 0, total: 0 });
  }

  const competenceMap = new Map();
  for (const c of competence) {
    competenceMap.set(`${c.teacher_id}:${c.discipline_id}`, c);
  }

  const groupOwnersMap = new Map();
  const disciplineOwnersMap = new Map();

  function trackOwner(unit, teacherId, delta) {
    if (!teacherId) return;
    const tid = Number(teacherId);
    const load = loadMap.get(tid);
    if (load) {
      if (Number(unit.semester) === 1) load.sem1 = round2(load.sem1 + delta * unit.hours);
      else load.sem2 = round2(load.sem2 + delta * unit.hours);
      load.total = round2(load.sem1 + load.sem2);
    }
  }

  function rebuildOwnerIndexes(assignments) {
    groupOwnersMap.clear();
    disciplineOwnersMap.clear();
    for (const a of assignments.values()) {
      if (!a.teacher_id) continue;
      const tid = Number(a.teacher_id);
      const u = a.unit;
      const gk = `${u.discipline_id}:${u.semester}:${u.lang || ''}`;
      if (!groupOwnersMap.has(gk)) groupOwnersMap.set(gk, new Set());
      groupOwnersMap.get(gk).add(tid);
      const dk = Number(u.discipline_id);
      if (!disciplineOwnersMap.has(dk)) disciplineOwnersMap.set(dk, new Set());
      disciplineOwnersMap.get(dk).add(tid);
    }
  }

  const assignments = new Map();
  const unlockedUnits = [];

  for (const u of units) {
    const isFixed = Boolean(u.locked) || (!onlyUnlocked ? false : false);
    // When onlyUnlocked=true (default), locked units stay fixed with their locked/existing teacher
    if (onlyUnlocked && u.locked) {
      const tid = u.locked_teacher_id ?? u.existing_teacher_id ?? null;
      if (tid) trackOwner(u, tid, 1);
      assignments.set(u.unit_key, {
        unit: u,
        unit_key: u.unit_key,
        teacher_id: tid,
        locked: true,
        source: u.existing_source || 'manual',
        score: null,
        warning: null,
        explanation: {
          locked: true,
          reasons: [{ code: 'LOCKED_PRESERVED', params: {} }],
          parts: null,
          alternatives: [],
          rejections: [],
        },
      });
    } else {
      unlockedUnits.push(u);
    }
  }

  rebuildOwnerIndexes(assignments);

  // Initial feasibility count for ordering
  function evalCandidates(unit) {
    const feasible = [];
    const rejections = new Map();
    for (const t of teachers) {
      const tid = Number(t.id);
      const load = loadMap.get(tid);
      const normInfo = normMap.get(tid);
      const comp = competenceMap.get(`${tid}:${unit.discipline_id}`) || null;
      const chk = checkHard(t, unit, {
        settings,
        competence: comp,
        teacherLoad: load,
        normInfo,
      });
      if (chk.ok) {
        const sc = score(t, unit, {
          settings,
          competence: comp,
          teacherLoad: load,
          normInfo,
          groupOwnersMap,
          disciplineOwnersMap,
        });
        feasible.push({ teacher: t, tid, chk, sc, comp, load: { ...load }, normInfo });
      } else {
        for (const f of chk.fails) {
          if (!rejections.has(f.code)) rejections.set(f.code, { count: 0, examples: [] });
          const rec = rejections.get(f.code);
          rec.count++;
          if (rec.examples.length < 3) rec.examples.push(t.full_name);
        }
      }
    }
    feasible.sort((a, b) => {
      if (Math.abs(b.sc.total - a.sc.total) > 1e-6) return b.sc.total - a.sc.total;
      const fillA = (a.load.total || 0) / (a.normInfo.norm || 1);
      const fillB = (b.load.total || 0) / (b.normInfo.norm || 1);
      if (Math.abs(fillA - fillB) > 1e-6) return fillA - fillB;
      return a.tid - b.tid;
    });
    return { feasible, rejections };
  }

  const initialCounts = new Map();
  for (const u of unlockedUnits) {
    initialCounts.set(u.unit_key, evalCandidates(u).feasible.length);
  }

  unlockedUnits.sort((a, b) => {
    const ca = initialCounts.get(a.unit_key) ?? 0;
    const cb = initialCounts.get(b.unit_key) ?? 0;
    if (ca !== cb) return ca - cb;
    if (Math.abs(b.hours - a.hours) > 1e-6) return b.hours - a.hours;
    return a.unit_key.localeCompare(b.unit_key);
  });

  // Greedy pass
  for (const u of unlockedUnits) {
    const { feasible, rejections } = evalCandidates(u);
    if (feasible.length > 0) {
      const best = feasible[0];
      const reasons = buildPositiveReasons(best.teacher, u, best.comp, best.load, best.normInfo, best.chk);
      const alternatives = feasible.slice(1, 4).map((c) => ({
        teacher_id: c.tid,
        name: c.teacher.full_name,
        score: c.sc.total,
      }));
      const warnCodes = best.chk.warns.map((w) => w.code);

      assignments.set(u.unit_key, {
        unit: u,
        unit_key: u.unit_key,
        teacher_id: best.tid,
        locked: false,
        source: 'auto',
        score: best.sc.total,
        warning: warnCodes.length ? warnCodes.join(',') : null,
        explanation: {
          reasons,
          parts: best.sc.parts,
          bonus: best.sc.bonus,
          alternatives,
          rejections: summarizeRejections(rejections),
        },
      });
      trackOwner(u, best.tid, 1);
      rebuildOwnerIndexes(assignments);
    } else {
      assignments.set(u.unit_key, {
        unit: u,
        unit_key: u.unit_key,
        teacher_id: null,
        locked: false,
        source: 'auto',
        score: null,
        warning: 'NO_CANDIDATE',
        explanation: {
          reasons: [],
          reasonsSummary: summarizeRejections(rejections),
          parts: null,
          alternatives: [],
          rejections: summarizeRejections(rejections),
        },
      });
    }
  }

  // Local improvement passes (up to 3 passes)
  const moves = [];
  const unlockedAssignedAsc = [...unlockedUnits].sort((a, b) => a.hours - b.hours);

  for (let pass = 1; pass <= 3; pass++) {
    let movedAny = false;
    for (const u of unlockedAssignedAsc) {
      const curAssign = assignments.get(u.unit_key);
      if (!curAssign || !curAssign.teacher_id) continue;

      const ownerId = curAssign.teacher_id;
      const ownerLoad = loadMap.get(ownerId);
      const ownerNorm = normMap.get(ownerId);
      if (!ownerLoad || !ownerNorm || ownerLoad.total <= ownerNorm.norm + 0.01) continue;

      // Temporarily remove from owner to evaluate alternatives cleanly
      trackOwner(u, ownerId, -1);
      curAssign.teacher_id = null;
      rebuildOwnerIndexes(assignments);

      const ownerComp = competenceMap.get(`${ownerId}:${u.discipline_id}`) || null;
      const ownerScore = score(teacherMap.get(ownerId), u, {
        settings,
        competence: ownerComp,
        teacherLoad: loadMap.get(ownerId),
        normInfo: ownerNorm,
        groupOwnersMap,
        disciplineOwnersMap,
      }).total;

      let chosen = null;
      for (const t of teachers) {
        const tid = Number(t.id);
        if (tid === ownerId) continue;
        const tLoad = loadMap.get(tid);
        const tNorm = normMap.get(tid);
        if (tLoad.total >= tNorm.min - 0.01) continue;
        if (tLoad.total + u.hours > tNorm.norm + 0.01) continue;

        const comp = competenceMap.get(`${tid}:${u.discipline_id}`) || null;
        const chk = checkHard(t, u, { settings, competence: comp, teacherLoad: tLoad, normInfo: tNorm });
        if (!chk.ok) continue;

        const sc = score(t, u, {
          settings,
          competence: comp,
          teacherLoad: tLoad,
          normInfo: tNorm,
          groupOwnersMap,
          disciplineOwnersMap,
        });
        if (ownerScore - sc.total <= 0.15) {
          if (!chosen || sc.total > chosen.sc.total) {
            chosen = { teacher: t, tid, chk, sc, comp, load: { ...tLoad }, normInfo: tNorm };
          }
        }
      }

      if (chosen) {
        const reasons = buildPositiveReasons(chosen.teacher, u, chosen.comp, chosen.load, chosen.normInfo, chosen.chk);
        curAssign.teacher_id = chosen.tid;
        curAssign.score = chosen.sc.total;
        curAssign.warning = chosen.chk.warns.length ? chosen.chk.warns.map((w) => w.code).join(',') : null;
        curAssign.explanation = {
          ...curAssign.explanation,
          reasons,
          parts: chosen.sc.parts,
          bonus: chosen.sc.bonus,
        };
        trackOwner(u, chosen.tid, 1);
        rebuildOwnerIndexes(assignments);
        moves.push({
          pass,
          unit_key: u.unit_key,
          from_teacher_id: ownerId,
          to_teacher_id: chosen.tid,
          hours: u.hours,
          score_diff: Math.round((chosen.sc.total - ownerScore) * 1000) / 1000,
        });
        movedAny = true;
      } else {
        // Restore to original owner
        curAssign.teacher_id = ownerId;
        trackOwner(u, ownerId, 1);
        rebuildOwnerIndexes(assignments);
      }
    }
    if (!movedAny) break;
  }

  let assignedUnits = 0;
  let unassignedUnits = 0;
  let hoursTotal = 0;
  let hoursAssigned = 0;
  const decisions = [];

  for (const a of assignments.values()) {
    hoursTotal = round2(hoursTotal + a.unit.hours);
    if (a.teacher_id) {
      assignedUnits++;
      hoursAssigned = round2(hoursAssigned + a.unit.hours);
    } else {
      unassignedUnits++;
    }
    decisions.push({
      unit_key: a.unit_key,
      teacher_id: a.teacher_id,
      hours: a.unit.hours,
      score: a.score,
      reasons: a.explanation.reasons || [],
      reasonsSummary: a.explanation.reasonsSummary || [],
    });
  }

  const ms = Date.now() - startedMs;
  const pctAssigned = hoursTotal > 0 ? round2((hoursAssigned / hoursTotal) * 100) : 0;

  return {
    assignments: [...assignments.values()],
    protocol: {
      startedAt,
      ms,
      units: units.length,
      assignedUnits,
      unassignedUnits,
      hoursTotal,
      hoursAssigned,
      pctAssigned,
      moves,
      settingsSnapshot: settings,
      decisions,
    },
  };
}

module.exports = {
  allocate,
  buildPositiveReasons,
  summarizeRejections,
};
