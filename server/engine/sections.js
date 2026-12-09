'use strict';

const { round2 } = require('../norms');

const P_HOUR_FIELDS = [
  'h_practice',
  'h_studio',
  'h_lab',
  'h_office',
  'h_exam',
  'h_prereq',
  'h_written',
  'h_coursework',
  'h_practice_lead',
  'h_diploma',
  'h_review',
  'h_master',
  'h_doctoral',
  'h_commission',
];

const P_VECTOR_NO_EXAM_FIELDS = P_HOUR_FIELDS.filter((f) => f !== 'h_exam');

function sumP(row) {
  let s = 0;
  for (const f of P_HOUR_FIELDS) {
    s += Number(row[f] || 0);
  }
  return round2(s);
}

function classifyPKind(row) {
  if (Number(row.h_lab || 0) > 0) return 'lab';
  if (Number(row.h_practice || 0) + Number(row.h_studio || 0) > 0) return 'practice';
  return 'other';
}

function buildUnits(loadRows, settings = {}, existingByRowPart = new Map(), disciplineMap = new Map()) {
  const maxSectionSize = Number(settings.maxSectionSize ?? 36);
  const autoMergeGroups = settings.autoMergeGroups !== false;

  const units = [];
  const sections = [];
  const mergeBuckets = new Map();

  for (const row of loadRows) {
    const disc = disciplineMap.get(row.discipline_id) || {};
    const discName = row.discipline_name || disc.name || '';
    const area = row.discipline_area ?? disc.area ?? '';
    const generic = Boolean(row.generic ?? disc.generic ?? 0);
    const hasGradSupervision = Number(row.h_master || 0) > 0 || Number(row.h_doctoral || 0) > 0;

    const hLec = round2(Number(row.h_lecture || 0));
    if (hLec > 0) {
      const exL = existingByRowPart.get(`${row.id}:L`);
      units.push({
        unit_key: `R${row.id}:L`,
        part: 'L',
        kind: 'lecture',
        is_section: false,
        section_id: null,
        row_ids: [row.id],
        load_row_id: row.id,
        discipline_id: row.discipline_id,
        discipline_name: discName,
        area,
        generic,
        semester: Number(row.semester),
        level: row.level,
        lang: row.lang,
        lang_required: row.lang_required || null,
        course: row.course,
        program: row.program,
        group_code: row.group_code,
        students: Number(row.students || 0),
        is_uv: Boolean(row.is_uv),
        hours: hLec,
        has_master_doctoral_supervision: hasGradSupervision,
        oversize: false,
        locked: Boolean(exL?.locked),
        locked_teacher_id: exL?.locked ? exL.teacher_id : null,
        existing_teacher_id: exL?.teacher_id ?? null,
        existing_source: exL?.source ?? null,
        existing_comment: exL?.comment ?? null,
      });
    }

    const hP = sumP(row);
    if (hP > 0) {
      const kind = classifyPKind(row);
      const exP = existingByRowPart.get(`${row.id}:P`);
      const students = Number(row.students || 0);
      const canConsiderMerge =
        autoMergeGroups &&
        (kind === 'practice' || kind === 'lab') &&
        students > 0 &&
        students <= maxSectionSize &&
        !exP?.locked;

      if (canConsiderMerge) {
        const pVec = P_VECTOR_NO_EXAM_FIELDS.map((f) => round2(Number(row[f] || 0))).join('|');
        const bucketKey = [
          row.discipline_id,
          row.semester,
          row.lang || '',
          row.level || '',
          row.course ?? '',
          kind,
          pVec,
        ].join('::');
        if (!mergeBuckets.has(bucketKey)) mergeBuckets.set(bucketKey, []);
        mergeBuckets.get(bucketKey).push({ row, hP, kind, discName, area, generic, hasGradSupervision, exP });
      } else {
        units.push({
          unit_key: `R${row.id}:P`,
          part: 'P',
          kind,
          is_section: false,
          section_id: null,
          row_ids: [row.id],
          load_row_id: row.id,
          discipline_id: row.discipline_id,
          discipline_name: discName,
          area,
          generic,
          semester: Number(row.semester),
          level: row.level,
          lang: row.lang,
          lang_required: row.lang_required || null,
          course: row.course,
          program: row.program,
          group_code: row.group_code,
          students,
          is_uv: Boolean(row.is_uv),
          hours: hP,
          has_master_doctoral_supervision: hasGradSupervision,
          oversize: (kind === 'practice' || kind === 'lab') && students > maxSectionSize,
          locked: Boolean(exP?.locked),
          locked_teacher_id: exP?.locked ? exP.teacher_id : null,
          existing_teacher_id: exP?.teacher_id ?? null,
          existing_source: exP?.source ?? null,
          existing_comment: exP?.comment ?? null,
        });
      }
    }
  }

  let secCounter = 1;
  for (const bucket of mergeBuckets.values()) {
    bucket.sort((a, b) => (Number(b.row.students || 0) - Number(a.row.students || 0)) || (a.row.id - b.row.id));
    const bins = [];
    for (const item of bucket) {
      const st = Number(item.row.students || 0);
      let placed = false;
      for (const bin of bins) {
        if (bin.students + st <= maxSectionSize) {
          bin.items.push(item);
          bin.students += st;
          placed = true;
          break;
        }
      }
      if (!placed) {
        bins.push({ students: st, items: [item] });
      }
    }

    for (const bin of bins) {
      if (bin.items.length >= 2) {
        const first = bin.items[0];
        const tempId = secCounter++;
        const groups = [...new Set(bin.items.map((i) => i.row.group_code).filter(Boolean))];
        const label = groups.join(' + ');
        const totalHours = round2(bin.items.reduce((acc, i) => acc + i.hP, 0));
        const sectionDef = {
          temp_id: tempId,
          label,
          students: bin.students,
          discipline_id: first.row.discipline_id,
          semester: Number(first.row.semester),
          lang: first.row.lang,
        };
        sections.push(sectionDef);

        units.push({
          unit_key: `S${tempId}`,
          part: 'P',
          kind: first.kind,
          is_section: true,
          temp_section_id: tempId,
          section_id: tempId,
          row_ids: bin.items.map((i) => i.row.id),
          load_row_id: first.row.id,
          discipline_id: first.row.discipline_id,
          discipline_name: first.discName,
          area: first.area,
          generic: first.generic,
          semester: Number(first.row.semester),
          level: first.row.level,
          lang: first.row.lang,
          lang_required: bin.items.find((i) => i.row.lang_required)?.row.lang_required || null,
          course: first.row.course,
          program: [...new Set(bin.items.map((i) => i.row.program).filter(Boolean))].join(', '),
          group_code: label,
          students: bin.students,
          is_uv: bin.items.some((i) => Boolean(i.row.is_uv)),
          hours: totalHours,
          has_master_doctoral_supervision: bin.items.some((i) => i.hasGradSupervision),
          oversize: false,
          locked: false,
          locked_teacher_id: null,
          existing_teacher_id: null,
          existing_source: null,
          existing_comment: null,
        });
      } else {
        const item = bin.items[0];
        const row = item.row;
        units.push({
          unit_key: `R${row.id}:P`,
          part: 'P',
          kind: item.kind,
          is_section: false,
          section_id: null,
          row_ids: [row.id],
          load_row_id: row.id,
          discipline_id: row.discipline_id,
          discipline_name: item.discName,
          area: item.area,
          generic: item.generic,
          semester: Number(row.semester),
          level: row.level,
          lang: row.lang,
          lang_required: row.lang_required || null,
          course: row.course,
          program: row.program,
          group_code: row.group_code,
          students: Number(row.students || 0),
          is_uv: Boolean(row.is_uv),
          hours: item.hP,
          has_master_doctoral_supervision: item.hasGradSupervision,
          oversize: false,
          locked: Boolean(item.exP?.locked),
          locked_teacher_id: item.exP?.locked ? item.exP.teacher_id : null,
          existing_teacher_id: item.exP?.teacher_id ?? null,
          existing_source: item.exP?.source ?? null,
          existing_comment: item.exP?.comment ?? null,
        });
      }
    }
  }

  return { units, sections };
}

module.exports = {
  P_HOUR_FIELDS,
  P_VECTOR_NO_EXAM_FIELDS,
  sumP,
  classifyPKind,
  buildUnits,
};
