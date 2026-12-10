'use strict';

const { q } = require('../db');
const { computeNorm, round2 } = require('../norms');
const { checkHard } = require('../engine/rules');
const { HOUR_FIELDS } = require('../import/xlsxUtil');
const {
  loadVariantBase,
  buildStoredUnits,
  formatUnitLabel,
  computeTeacherLoadsFromUnits,
  safeJsonParse,
} = require('../variantContext');

const KIND_LABELS_RU = {
  h_lecture: 'Лекция (Д)',
  h_practice: 'Практическое занятие (ТС)',
  h_studio: 'Студийное занятие (СС)',
  h_lab: 'Лабораторное занятие (ЗС)',
  h_office: 'СРСП / Офисные часы',
  h_exam: 'Экзамен, зачет, РК',
  h_prereq: 'Пререквизиты',
  h_written: 'Письменные работы',
  h_coursework: 'Курсовые работы / проекты',
  h_practice_lead: 'Руководство практикой',
  h_diploma: 'Руководство дипломными / Эдвайзер',
  h_review: 'Рецензирование',
  h_master: 'Магистерские диссертации',
  h_doctoral: 'Докторские диссертации',
  h_commission: 'Участие в ГЭК, АК',
};

const CHANGE_ACTIONS_RU = {
  assign: 'Назначение',
  unassign: 'Снятие назначения',
  lock: 'Закрепление',
  unlock: 'Снятие закрепления',
  allocate: 'Автораспределение',
  transition: 'Смена статуса',
  undo: 'Отмена изменения',
};

const CHANGE_STATES_RU = {
  applied: 'Применено',
  pending: 'Ожидает утверждения',
  rejected: 'Отклонено',
  undone: 'Отменено',
};

const STATUS_RU = {
  draft: 'Черновик',
  imported: 'Данные импортированы',
  allocating: 'Выполняется распределение',
  conflicts: 'Устранение конфликтов',
  submitted: 'Передано на согласование',
  returned: 'Возвращено на доработку',
  agreed: 'Согласовано',
  approved: 'Утверждено',
  archived: 'Архивная версия',
};

const REASON_RU = {
  PROFILE_MATCH: 'Профиль/матрица компетенций',
  HAS_DEGREE: 'Учёная степень',
  HAS_TITLE: 'Учёное звание',
  EXPERIENCE: 'Опыт преподавания',
  LANG_OK: 'Владеет языком обучения',
  WITHIN_NORM: 'В пределах нормы',
  WITHIN_MAX: 'В пределах максимума',
  LOCKED_PRESERVED: 'Закреплено вручную',
  MANUAL_ASSIGN: 'Назначено вручную',
  MANUAL_UNASSIGN: 'Снято вручную',
  GENERIC_UNIT: 'Общекафедральная нагрузка',
  DEGREE_UNKNOWN: 'Степень не заполнена',
  APPROVAL_NEEDED: 'Требуется согласование по матрице',
  SEMESTER_IMBALANCE: 'Дисбаланс семестров',
  NO_COMPETENCE: 'Нет компетенции в матрице',
  FORBIDDEN: 'Запрещено матрицей',
  LANG: 'Несоответствие языка',
  LEVEL: 'Уровень ОП не разрешён',
  KIND_NOT_ALLOWED: 'Вид занятия не разрешён',
  LECTURE_RULE: 'Нет степени/звания для лекций',
  MASTER_DEGREE: 'Нет степени для магистратуры/доктор.',
  OVER_MAX: 'Превышение макс. нагрузки',
  UNDERLOAD: 'Добор до минимальной нормы',
  PINNED_OTHER: 'Закреплено за другим преподавателем',
  UNAVAILABLE: 'Преподаватель недоступен в семестре',
  INACTIVE: 'Преподаватель неактивен',
};

function fmtLocalDateTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fmtChangeValue(obj, teacherMap) {
  if (!obj) return '—';
  if ('teacher_id' in obj) {
    return obj.teacher_id ? (teacherMap.get(Number(obj.teacher_id)) || `#${obj.teacher_id}`) : '— не назначен';
  }
  if (obj.status) return STATUS_RU[obj.status] || obj.status;
  if ('pctAssigned' in obj) {
    return `Распределено ${obj.pctAssigned}% (назначено ${obj.assignedUnits} ед., не распределено ${obj.unassignedUnits} ед.)`;
  }
  if ('locked' in obj) return obj.locked ? 'Закреплено' : 'Не закреплено';
  return '—';
}

function fmtReasonSummary(reasonsSummary = []) {
  if (!Array.isArray(reasonsSummary) || reasonsSummary.length === 0) return 'Нет данных';
  return reasonsSummary
    .map((r) => `${REASON_RU[r.code] || r.code} (${r.count} преп.${r.examples?.length ? ': ' + r.examples.join(', ') : ''})`)
    .join('; ');
}

function stdDev(arr) {
  if (!arr.length) return 0;
  const mean = arr.reduce((a, b) => a + b, 0) / arr.length;
  const variance = arr.reduce((a, b) => a + (b - mean) ** 2, 0) / arr.length;
  return round2(Math.sqrt(variance));
}

const REPORT_DEFS = [
  {
    id: 'summary',
    titleKey: 'rep.summary',
    params: ['variant'],
    build(params) {
      const base = loadVariantBase(Number(params.variant));
      const units = buildStoredUnits(base);
      const activeTeachers = base.teachers.filter((t) => t.active !== 0);
      const { loads, norms } = computeTeacherLoadsFromUnits(units, activeTeachers, base.settings);

      const columns = [
        { key: 'full_name', label: 'Преподаватель' },
        { key: 'position', label: 'Должность' },
        { key: 'degree', label: 'Степень / Звание' },
        { key: 'rate', label: 'Ставка', align: 'right' },
        { key: 'norm', label: 'Норма (ч)', align: 'right' },
        { key: 'sem1', label: 'I сем. (ч)', align: 'right' },
        { key: 'sem2', label: 'II сем. (ч)', align: 'right' },
        { key: 'total', label: 'Итого (ч)', align: 'right' },
        { key: 'fill', label: '% вып.', align: 'right' },
        { key: 'status', label: 'Статус' },
      ];

      let totNorm = 0, totS1 = 0, totS2 = 0, totAll = 0;
      const rows = activeTeachers.map((t) => {
        const l = loads.get(Number(t.id)) || { sem1: 0, sem2: 0, total: 0 };
        const n = norms.get(Number(t.id));
        const fill = n.norm > 0 ? round2((l.total / n.norm) * 100) : 0;
        let st = 'В норме';
        if (l.total > n.max + 0.01) st = `Перегрузка (+${round2(l.total - n.max)})`;
        else if (l.total < n.min - 0.01) st = `Недобор (-${round2(n.min - l.total)})`;
        totNorm = round2(totNorm + n.norm);
        totS1 = round2(totS1 + l.sem1);
        totS2 = round2(totS2 + l.sem2);
        totAll = round2(totAll + l.total);
        const degTit = [t.degree, t.title].filter((x) => x && x !== '-').join(' / ') || '—';
        return {
          full_name: t.full_name,
          position: t.position,
          degree: degTit,
          rate: n.effectiveRate,
          norm: n.norm,
          sem1: l.sem1,
          sem2: l.sem2,
          total: l.total,
          fill,
          status: st,
        };
      });

      const deptTotal = round2(units.reduce((s, u) => s + u.hours, 0));
      const unass = round2(deptTotal - totAll);

      return {
        columns,
        rows,
        totals: {
          full_name: `ИТОГО по ППС (кафедра: ${deptTotal} ч, нераспр.: ${unass} ч)`,
          position: `${rows.length} сотр.`,
          degree: '',
          rate: '',
          norm: totNorm,
          sem1: totS1,
          sem2: totS2,
          total: totAll,
          fill: totNorm > 0 ? round2((totAll / totNorm) * 100) : 0,
          status: unass > 0 ? `Остаток ${unass} ч` : 'Распределено',
        },
        meta: { variant: base.variant, deptTotal, assigned: totAll, unassigned: unass },
      };
    },
  },
  {
    id: 'individual',
    titleKey: 'rep.individual',
    params: ['variant', 'teacher'],
    build(params) {
      const base = loadVariantBase(Number(params.variant));
      const teacherId = Number(params.teacher || base.teachers[0]?.id || 0);
      const teacher = base.teachers.find((t) => Number(t.id) === teacherId);
      if (!teacher) {
        return { columns: [], rows: [], totals: {}, meta: { variant: base.variant } };
      }

      // Build row-level assignments for this teacher
      const assignMap = new Map();
      for (const a of base.assignments) {
        if (Number(a.teacher_id) === teacherId) {
          assignMap.set(`${a.load_row_id}:${a.part}`, a);
        }
      }

      const columns = [
        { key: 'semester', label: 'Семестр' },
        { key: 'part', label: 'Часть' },
        { key: 'discipline', label: 'Дисциплина / вид работы' },
        { key: 'credits', label: 'Кред.', align: 'right' },
        { key: 'course', label: 'Курс', align: 'right' },
        { key: 'group_code', label: 'Группа' },
        { key: 'lang', label: 'Язык' },
        { key: 'students', label: 'Обуч.', align: 'right' },
        { key: 'h_lecture', label: 'Лек', align: 'right' },
        { key: 'h_practice', label: 'Практ', align: 'right' },
        { key: 'h_lab', label: 'Лаб', align: 'right' },
        { key: 'h_office', label: 'СРСП', align: 'right' },
        { key: 'h_exam', label: 'Экз', align: 'right' },
        { key: 'h_other', label: 'Иные', align: 'right' },
        { key: 'total', label: 'Всего', align: 'right' },
      ];

      const rows = [];
      const rawRows = [];
      let s1 = 0, s2 = 0, sumLec = 0, sumPrac = 0, sumLab = 0, sumOff = 0, sumEx = 0, sumOth = 0;

      for (const lr of base.loadRows) {
        const aL = assignMap.get(`${lr.id}:L`);
        const aP = assignMap.get(`${lr.id}:P`);
        if (!aL && !aP) continue;

        const hLec = aL ? round2(lr.h_lecture) : 0;
        const hPrac = aP ? round2(lr.h_practice + lr.h_studio) : 0;
        const hLab = aP ? round2(lr.h_lab) : 0;
        const hOff = aP ? round2(lr.h_office) : 0;
        const hEx = aP ? round2(lr.h_exam) : 0;
        const hOth = aP
          ? round2(lr.h_prereq + lr.h_written + lr.h_coursework + lr.h_practice_lead + lr.h_diploma + lr.h_review + lr.h_master + lr.h_doctoral + lr.h_commission)
          : 0;
        const tot = round2(hLec + hPrac + hLab + hOff + hEx + hOth);
        if (tot <= 0) continue;

        if (lr.semester === 1) s1 = round2(s1 + tot);
        else s2 = round2(s2 + tot);

        sumLec = round2(sumLec + hLec);
        sumPrac = round2(sumPrac + hPrac);
        sumLab = round2(sumLab + hLab);
        sumOff = round2(sumOff + hOff);
        sumEx = round2(sumEx + hEx);
        sumOth = round2(sumOth + hOth);

        rows.push({
          semester: lr.semester === 1 ? 'I сем.' : 'II сем.',
          part: aL && aP ? 'Д + П' : aL ? 'Д' : 'П',
          discipline: lr.discipline_name,
          credits: lr.credits ?? '',
          course: lr.course ?? '',
          group_code: lr.group_code || '—',
          lang: lr.lang,
          students: lr.students || 0,
          h_lecture: hLec,
          h_practice: hPrac,
          h_lab: hLab,
          h_office: hOff,
          h_exam: hEx,
          h_other: hOth,
          total: tot,
        });

        rawRows.push({
          ...lr,
          hasL: Boolean(aL),
          hasP: Boolean(aP),
          rowTotal: tot,
        });
      }

      const normInfo = computeNorm(teacher, base.settings);
      return {
        columns,
        rows,
        totals: {
          semester: 'ИТОГО',
          part: '',
          discipline: `Норма: ${normInfo.norm} ч (I сем: ${s1} ч, II сем: ${s2} ч)`,
          credits: '',
          course: '',
          group_code: '',
          lang: '',
          students: '',
          h_lecture: sumLec,
          h_practice: sumPrac,
          h_lab: sumLab,
          h_office: sumOff,
          h_exam: sumEx,
          h_other: sumOth,
          total: round2(s1 + s2),
        },
        meta: { variant: base.variant, teacher, normInfo, sem1: s1, sem2: s2, rawRows },
      };
    },
  },
  {
    id: 'by-discipline',
    titleKey: 'rep.byDiscipline',
    params: ['variant'],
    build(params) {
      const base = loadVariantBase(Number(params.variant));
      const units = buildStoredUnits(base);
      const teacherMap = new Map(base.teachers.map((t) => [Number(t.id), t.full_name]));
      const byDisc = new Map();

      for (const u of units) {
        if (!byDisc.has(u.discipline_id)) {
          byDisc.set(u.discipline_id, {
            discipline: u.discipline_name,
            hours_total: 0,
            hours_assigned: 0,
            hours_unassigned: 0,
            teachers: new Set(),
            units_count: 0,
          });
        }
        const d = byDisc.get(u.discipline_id);
        d.units_count++;
        d.hours_total = round2(d.hours_total + u.hours);
        if (u.teacher_id) {
          d.hours_assigned = round2(d.hours_assigned + u.hours);
          d.teachers.add(teacherMap.get(Number(u.teacher_id)) || `#${u.teacher_id}`);
        } else {
          d.hours_unassigned = round2(d.hours_unassigned + u.hours);
        }
      }

      const columns = [
        { key: 'discipline', label: 'Дисциплина' },
        { key: 'units_count', label: 'Единиц', align: 'right' },
        { key: 'hours_total', label: 'Всего (ч)', align: 'right' },
        { key: 'hours_assigned', label: 'Распр. (ч)', align: 'right' },
        { key: 'hours_unassigned', label: 'Остаток (ч)', align: 'right' },
        { key: 'teachers', label: 'Преподаватели' },
      ];
      const rows = [...byDisc.values()]
        .sort((a, b) => a.discipline.localeCompare(b.discipline))
        .map((d) => ({ ...d, teachers: [...d.teachers].join(', ') || '—' }));

      return {
        columns,
        rows,
        totals: {
          discipline: 'ИТОГО',
          units_count: rows.reduce((s, r) => s + r.units_count, 0),
          hours_total: round2(rows.reduce((s, r) => s + r.hours_total, 0)),
          hours_assigned: round2(rows.reduce((s, r) => s + r.hours_assigned, 0)),
          hours_unassigned: round2(rows.reduce((s, r) => s + r.hours_unassigned, 0)),
          teachers: '',
        },
        meta: { variant: base.variant },
      };
    },
  },
  {
    id: 'by-semester',
    titleKey: 'rep.bySemester',
    params: ['variant'],
    build(params) {
      const base = loadVariantBase(Number(params.variant));
      const units = buildStoredUnits(base);
      const map = new Map();

      for (const u of units) {
        const k = `${u.semester}:${u.lang}`;
        if (!map.has(k)) {
          map.set(k, {
            semester: u.semester === 1 ? 'I семестр' : 'II семестр',
            lang: u.lang || '—',
            units: 0,
            hours_total: 0,
            hours_assigned: 0,
            hours_unassigned: 0,
          });
        }
        const rec = map.get(k);
        rec.units++;
        rec.hours_total = round2(rec.hours_total + u.hours);
        if (u.teacher_id) rec.hours_assigned = round2(rec.hours_assigned + u.hours);
        else rec.hours_unassigned = round2(rec.hours_unassigned + u.hours);
      }

      const rows = [...map.values()].sort((a, b) => (a.semester + a.lang).localeCompare(b.semester + b.lang));
      return {
        columns: [
          { key: 'semester', label: 'Семестр' },
          { key: 'lang', label: 'Язык' },
          { key: 'units', label: 'Единиц', align: 'right' },
          { key: 'hours_total', label: 'Всего (ч)', align: 'right' },
          { key: 'hours_assigned', label: 'Распр. (ч)', align: 'right' },
          { key: 'hours_unassigned', label: 'Не распр. (ч)', align: 'right' },
        ],
        rows,
        totals: {
          semester: 'ИТОГО',
          lang: '',
          units: rows.reduce((s, r) => s + r.units, 0),
          hours_total: round2(rows.reduce((s, r) => s + r.hours_total, 0)),
          hours_assigned: round2(rows.reduce((s, r) => s + r.hours_assigned, 0)),
          hours_unassigned: round2(rows.reduce((s, r) => s + r.hours_unassigned, 0)),
        },
        meta: { variant: base.variant },
      };
    },
  },
  {
    id: 'by-program',
    titleKey: 'rep.byProgram',
    params: ['variant'],
    build(params) {
      const base = loadVariantBase(Number(params.variant));
      const units = buildStoredUnits(base);
      const map = new Map();

      for (const u of units) {
        const prog = u.program || 'Общие / без группы';
        if (!map.has(prog)) {
          map.set(prog, { program: prog, level: u.level, units: 0, hours_total: 0, hours_assigned: 0, hours_unassigned: 0 });
        }
        const r = map.get(prog);
        r.units++;
        r.hours_total = round2(r.hours_total + u.hours);
        if (u.teacher_id) r.hours_assigned = round2(r.hours_assigned + u.hours);
        else r.hours_unassigned = round2(r.hours_unassigned + u.hours);
      }
      const rows = [...map.values()].sort((a, b) => b.hours_total - a.hours_total);
      return {
        columns: [
          { key: 'program', label: 'Образовательная программа' },
          { key: 'level', label: 'Уровень' },
          { key: 'units', label: 'Единиц', align: 'right' },
          { key: 'hours_total', label: 'Всего (ч)', align: 'right' },
          { key: 'hours_assigned', label: 'Распр. (ч)', align: 'right' },
          { key: 'hours_unassigned', label: 'Не распр. (ч)', align: 'right' },
        ],
        rows,
        totals: {
          program: 'ИТОГО',
          level: '',
          units: rows.reduce((s, r) => s + r.units, 0),
          hours_total: round2(rows.reduce((s, r) => s + r.hours_total, 0)),
          hours_assigned: round2(rows.reduce((s, r) => s + r.hours_assigned, 0)),
          hours_unassigned: round2(rows.reduce((s, r) => s + r.hours_unassigned, 0)),
        },
        meta: { variant: base.variant },
      };
    },
  },
  {
    id: 'by-kind',
    titleKey: 'rep.byKind',
    params: ['variant'],
    build(params) {
      const base = loadVariantBase(Number(params.variant));
      const sums = {};
      for (const f of HOUR_FIELDS) sums[f] = { sem1: 0, sem2: 0, total: 0 };

      for (const lr of base.loadRows) {
        const sKey = lr.semester === 1 ? 'sem1' : 'sem2';
        for (const f of HOUR_FIELDS) {
          const v = Number(lr[f] || 0);
          sums[f][sKey] = round2(sums[f][sKey] + v);
          sums[f].total = round2(sums[f].total + v);
        }
      }

      const rows = HOUR_FIELDS.map((f) => ({
        kind: KIND_LABELS_RU[f] || f,
        sem1: sums[f].sem1,
        sem2: sums[f].sem2,
        total: sums[f].total,
      }));

      return {
        columns: [
          { key: 'kind', label: 'Вид учебной работы' },
          { key: 'sem1', label: 'I семестр (ч)', align: 'right' },
          { key: 'sem2', label: 'II семестр (ч)', align: 'right' },
          { key: 'total', label: 'Учебный год (ч)', align: 'right' },
        ],
        rows,
        totals: {
          kind: 'ИТОГО',
          sem1: round2(rows.reduce((s, r) => s + r.sem1, 0)),
          sem2: round2(rows.reduce((s, r) => s + r.sem2, 0)),
          total: round2(rows.reduce((s, r) => s + r.total, 0)),
        },
        meta: { variant: base.variant },
      };
    },
  },
  {
    id: 'unassigned',
    titleKey: 'rep.unassigned',
    params: ['variant'],
    build(params) {
      const base = loadVariantBase(Number(params.variant));
      const units = buildStoredUnits(base).filter((u) => !u.teacher_id);
      const rows = units.map((u) => ({
        discipline: u.discipline_name,
        semester: u.semester === 1 ? 'I сем.' : 'II сем.',
        level: u.level,
        lang: u.lang,
        part: u.part === 'L' ? 'Лекция' : u.kind === 'lab' ? 'Лаб.' : u.kind === 'practice' ? 'Практ.' : 'Прочее',
        group_code: u.group_code || '—',
        students: u.students,
        hours: u.hours,
        reason: fmtReasonSummary(u.explanation?.reasonsSummary || []),
      }));
      return {
        columns: [
          { key: 'discipline', label: 'Дисциплина' },
          { key: 'semester', label: 'Сем.' },
          { key: 'level', label: 'Уровень' },
          { key: 'lang', label: 'Язык' },
          { key: 'part', label: 'Вид' },
          { key: 'group_code', label: 'Группа' },
          { key: 'students', label: 'Студ.', align: 'right' },
          { key: 'hours', label: 'Часы', align: 'right' },
          { key: 'reason', label: 'Причины нераспределения' },
        ],
        rows,
        totals: {
          discipline: `ИТОГО (${rows.length} поз.)`,
          semester: '', level: '', lang: '', part: '', group_code: '', students: '',
          hours: round2(rows.reduce((s, r) => s + r.hours, 0)),
          reason: '',
        },
        meta: { variant: base.variant },
      };
    },
  },
  {
    id: 'norm-deviation',
    titleKey: 'rep.normDeviation',
    params: ['variant'],
    build(params) {
      const base = loadVariantBase(Number(params.variant));
      const units = buildStoredUnits(base);
      const activeTeachers = base.teachers.filter((t) => t.active !== 0);
      const { loads, norms } = computeTeacherLoadsFromUnits(units, activeTeachers, base.settings);

      const rows = activeTeachers.map((t) => {
        const l = loads.get(Number(t.id)) || { sem1: 0, sem2: 0, total: 0 };
        const n = norms.get(Number(t.id));
        const diff = round2(l.total - n.norm);
        const diffPct = n.norm > 0 ? round2((diff / n.norm) * 100) : 0;
        let kind = 'Норма';
        if (l.total > n.max + 0.01) kind = 'Превышение (> макс.)';
        else if (l.total < n.min - 0.01) kind = 'Недобор (< мин.)';
        return {
          full_name: t.full_name,
          rate: n.effectiveRate,
          min: n.min,
          norm: n.norm,
          max: n.max,
          total: l.total,
          diff,
          diff_pct: `${diff >= 0 ? '+' : ''}${diffPct}%`,
          kind,
        };
      });

      return {
        columns: [
          { key: 'full_name', label: 'Преподаватель' },
          { key: 'rate', label: 'Ставка', align: 'right' },
          { key: 'min', label: 'Мин.', align: 'right' },
          { key: 'norm', label: 'Норма', align: 'right' },
          { key: 'max', label: 'Макс.', align: 'right' },
          { key: 'total', label: 'Факт (ч)', align: 'right' },
          { key: 'diff', label: 'Откл. (ч)', align: 'right' },
          { key: 'diff_pct', label: 'Откл. (%)', align: 'right' },
          { key: 'kind', label: 'Заключение' },
        ],
        rows,
        totals: {
          full_name: 'ИТОГО',
          rate: '',
          min: round2(rows.reduce((s, r) => s + r.min, 0)),
          norm: round2(rows.reduce((s, r) => s + r.norm, 0)),
          max: round2(rows.reduce((s, r) => s + r.max, 0)),
          total: round2(rows.reduce((s, r) => s + r.total, 0)),
          diff: round2(rows.reduce((s, r) => s + r.diff, 0)),
          diff_pct: '',
          kind: '',
        },
        meta: { variant: base.variant },
      };
    },
  },
  {
    id: 'qualification',
    titleKey: 'rep.qualification',
    params: ['variant'],
    build(params) {
      const base = loadVariantBase(Number(params.variant));
      const units = buildStoredUnits(base).filter((u) => u.teacher_id);
      const teacherMap = new Map(base.teachers.map((t) => [Number(t.id), t]));
      const compMap = new Map(base.competence.map((c) => [`${c.teacher_id}:${c.discipline_id}`, c]));
      const { loads, norms } = computeTeacherLoadsFromUnits(units, base.teachers, base.settings);

      const rows = units.map((u) => {
        const tid = Number(u.teacher_id);
        const t = teacherMap.get(tid);
        const totalLoad = loads.get(tid) || { sem1: 0, sem2: 0, total: 0 };
        const loadBefore = {
          sem1: u.semester === 1 ? round2(totalLoad.sem1 - u.hours) : totalLoad.sem1,
          sem2: u.semester === 2 ? round2(totalLoad.sem2 - u.hours) : totalLoad.sem2,
          total: round2(totalLoad.total - u.hours),
        };
        const chk = t
          ? checkHard(t, { ...u, locked: false, locked_teacher_id: null }, {
              settings: base.settings,
              competence: compMap.get(`${tid}:${u.discipline_id}`) || null,
              teacherLoad: loadBefore,
              normInfo: norms.get(tid),
            })
          : { ok: false, fails: [], warns: [] };

        return {
          discipline: u.discipline_name,
          group_code: u.group_code || '—',
          part: u.part === 'L' ? 'Лекция' : u.kind,
          hours: u.hours,
          teacher: t ? t.full_name : '—',
          status: chk.ok ? (chk.warns.length ? 'С предупреждением' : 'Соответствует') : 'Нарушение',
          details: [...chk.fails.map((f) => f.code), ...chk.warns.map((w) => w.code)].join(', ') || 'Все проверки пройдены',
          comment: u.comment || '',
        };
      });

      return {
        columns: [
          { key: 'discipline', label: 'Дисциплина' },
          { key: 'group_code', label: 'Группа' },
          { key: 'part', label: 'Вид' },
          { key: 'hours', label: 'Часы', align: 'right' },
          { key: 'teacher', label: 'Преподаватель' },
          { key: 'status', label: 'Статус проверки' },
          { key: 'details', label: 'Замечания / коды' },
          { key: 'comment', label: 'Комментарий' },
        ],
        rows,
        totals: {
          discipline: `Проверено назначений: ${rows.length}`,
          group_code: '', part: '',
          hours: round2(rows.reduce((s, r) => s + r.hours, 0)),
          teacher: '',
          status: `Нарушений: ${rows.filter((r) => r.status === 'Нарушение').length}`,
          details: '', comment: '',
        },
        meta: { variant: base.variant },
      };
    },
  },
  {
    id: 'degrees',
    titleKey: 'rep.degrees',
    params: ['variant'],
    build(params) {
      const base = loadVariantBase(Number(params.variant));
      const units = buildStoredUnits(base);
      const activeTeachers = base.teachers.filter((t) => t.active !== 0);

      const lecTotalByT = new Map();
      const allTotalByT = new Map();
      let deptLecTotal = 0;

      for (const u of units) {
        if (u.part === 'L') deptLecTotal = round2(deptLecTotal + u.hours);
        if (!u.teacher_id) continue;
        const tid = Number(u.teacher_id);
        allTotalByT.set(tid, round2((allTotalByT.get(tid) || 0) + u.hours));
        if (u.part === 'L') lecTotalByT.set(tid, round2((lecTotalByT.get(tid) || 0) + u.hours));
      }

      const rows = activeTeachers.map((t) => {
        const lecH = lecTotalByT.get(Number(t.id)) || 0;
        const totH = allTotalByT.get(Number(t.id)) || 0;
        const lecShare = deptLecTotal > 0 ? round2((lecH / deptLecTotal) * 100) : 0;
        return {
          full_name: t.full_name,
          position: t.position,
          degree: t.degree || 'не указана',
          title: t.title || '—',
          lec_hours: lecH,
          total_hours: totH,
          lec_share: `${lecShare}%`,
        };
      });

      const assignedLec = round2(rows.reduce((s, r) => s + r.lec_hours, 0));
      return {
        columns: [
          { key: 'full_name', label: 'Преподаватель' },
          { key: 'position', label: 'Должность' },
          { key: 'degree', label: 'Ученая степень' },
          { key: 'title', label: 'Ученое звание' },
          { key: 'lec_hours', label: 'Лекционные (ч)', align: 'right' },
          { key: 'total_hours', label: 'Всего (ч)', align: 'right' },
          { key: 'lec_share', label: 'Доля от всех лекций', align: 'right' },
        ],
        rows,
        totals: {
          full_name: 'ИТОГО',
          position: '', degree: '', title: '',
          lec_hours: assignedLec,
          total_hours: round2(rows.reduce((s, r) => s + r.total_hours, 0)),
          lec_share: deptLecTotal > 0 ? `${round2((assignedLec / deptLecTotal) * 100)}%` : '0%',
        },
        meta: { variant: base.variant, deptLecTotal },
      };
    },
  },
  {
    id: 'protocol',
    titleKey: 'rep.protocol',
    params: ['variant'],
    build(params) {
      const base = loadVariantBase(Number(params.variant));
      const proto = safeJsonParse(base.variant.last_protocol, null);
      if (!proto) {
        return {
          columns: [{ key: 'info', label: 'Статус протокола' }],
          rows: [{ info: 'Автоматическое распределение для данного варианта еще не выполнялось.' }],
          totals: {},
          meta: { variant: base.variant },
        };
      }
      const teacherMap = new Map(base.teachers.map((t) => [Number(t.id), t.full_name]));
      const unitMap = new Map(buildStoredUnits(base).map((u) => [u.unit_key, u]));

      const rows = (proto.decisions || []).map((d) => {
        const u = unitMap.get(d.unit_key);
        return {
          unit_key: d.unit_key,
          discipline: u ? u.discipline_name : d.unit_key,
          group_code: u ? (u.group_code || '—') : '',
          hours: d.hours,
          teacher: d.teacher_id ? (teacherMap.get(Number(d.teacher_id)) || `#${d.teacher_id}`) : 'Не распределено',
          score: d.score !== null && d.score !== undefined ? d.score : '—',
          basis: d.teacher_id
            ? (d.reasons || []).map((r) => REASON_RU[r.code] || r.code).join(', ')
            : fmtReasonSummary(d.reasonsSummary || []),
        };
      });

      return {
        columns: [
          { key: 'unit_key', label: 'Код единицы' },
          { key: 'discipline', label: 'Дисциплина' },
          { key: 'group_code', label: 'Группа' },
          { key: 'hours', label: 'Часы', align: 'right' },
          { key: 'teacher', label: 'Назначен' },
          { key: 'score', label: 'Оценка S', align: 'right' },
          { key: 'basis', label: 'Основание / причины' },
        ],
        rows,
        totals: {
          unit_key: 'ИТОГО',
          discipline: `Запуск: ${proto.startedAt} (${proto.ms} мс), ходов оптимизации: ${(proto.moves || []).length}`,
          group_code: '',
          hours: proto.hoursTotal,
          teacher: `Распр.: ${proto.hoursAssigned} ч (${proto.pctAssigned}%)`,
          score: '',
          basis: '',
        },
        meta: { variant: base.variant, protocol: proto },
      };
    },
  },
  {
    id: 'changes',
    titleKey: 'rep.changes',
    params: ['variant'],
    build(params) {
      const variantId = Number(params.variant);
      const base = loadVariantBase(variantId);
      const teacherMap = new Map(base.teachers.map((t) => [Number(t.id), t.full_name]));
      const unitMap = new Map(buildStoredUnits(base).map((u) => [u.unit_key, u]));
      const logs = q(
        `SELECT cl.*, u.name AS user_name
         FROM change_log cl LEFT JOIN users u ON u.id = cl.user_id
         WHERE cl.variant_id = ?
         ORDER BY cl.id DESC`,
        [variantId]
      ).all();

      const rows = logs.map((l) => {
        const bef = safeJsonParse(l.before, null);
        const aft = safeJsonParse(l.after, null);
        return {
          at: fmtLocalDateTime(l.at),
          user_name: l.user_name || 'Система',
          action: CHANGE_ACTIONS_RU[l.action] || l.action,
          unit_key: formatUnitLabel(l.unit_key, unitMap),
          before_val: fmtChangeValue(bef, teacherMap),
          after_val: fmtChangeValue(aft, teacherMap),
          state: CHANGE_STATES_RU[l.state] || l.state,
          comment: l.comment || '',
        };
      });

      return {
        columns: [
          { key: 'at', label: 'Дата / время' },
          { key: 'user_name', label: 'Пользователь' },
          { key: 'action', label: 'Действие' },
          { key: 'unit_key', label: 'Единица' },
          { key: 'before_val', label: 'Было' },
          { key: 'after_val', label: 'Стало' },
          { key: 'state', label: 'Состояние' },
          { key: 'comment', label: 'Комментарий' },
        ],
        rows,
        totals: { at: `Всего записей: ${rows.length}`, user_name: '', action: '', unit_key: '', before_val: '', after_val: '', state: '', comment: '' },
        meta: { variant: base.variant },
      };
    },
  },
  {
    id: 'compare',
    titleKey: 'rep.compare',
    params: ['variant', 'compare'],
    build(params) {
      const v1Id = Number(params.variant);
      let v2Id = Number(params.compare || 0);
      const base1 = loadVariantBase(v1Id);
      if (!v2Id) {
        const other = q('SELECT id FROM variants WHERE year_id = ? AND id != ? ORDER BY id LIMIT 1', [base1.variant.year_id, v1Id]).get();
        v2Id = other ? other.id : v1Id;
      }
      const base2 = loadVariantBase(v2Id);

      const units1 = buildStoredUnits(base1);
      const units2 = buildStoredUnits(base2);
      const activeTeachers = base1.teachers.filter((t) => t.active !== 0);
      const tMap = new Map(activeTeachers.map((t) => [Number(t.id), t.full_name]));

      const stats1 = computeTeacherLoadsFromUnits(units1, activeTeachers, base1.settings);
      const stats2 = computeTeacherLoadsFromUnits(units2, activeTeachers, base2.settings);

      // Compare by (load_row_id, part) so merged sections vs unmerged rows compare accurately!
      const assign1 = new Map(base1.assignments.map((a) => [`${a.load_row_id}:${a.part}`, a.teacher_id]));
      const assign2 = new Map(base2.assignments.map((a) => [`${a.load_row_id}:${a.part}`, a.teacher_id]));

      let totalRowParts = 0;
      let matchingRowParts = 0;
      let matchingHours = 0;
      let totalHours = 0;
      const diffs = [];

      for (const lr of base1.loadRows) {
        if (Number(lr.h_lecture || 0) > 0) {
          const k = `${lr.id}:L`;
          const t1 = assign1.get(k) ?? null;
          const t2 = assign2.get(k) ?? null;
          totalRowParts++;
          totalHours = round2(totalHours + lr.h_lecture);
          if (t1 === t2) {
            matchingRowParts++;
            matchingHours = round2(matchingHours + lr.h_lecture);
          } else {
            diffs.push({
              discipline: lr.discipline_name,
              group_code: lr.group_code || '—',
              part: 'Лекция',
              hours: lr.h_lecture,
              v1_teacher: t1 ? (tMap.get(Number(t1)) || `#${t1}`) : '—',
              v2_teacher: t2 ? (tMap.get(Number(t2)) || `#${t2}`) : '—',
            });
          }
        }
        const hP = round2(Number(lr.h_total || 0) - Number(lr.h_lecture || 0));
        if (hP > 0) {
          const k = `${lr.id}:P`;
          const t1 = assign1.get(k) ?? null;
          const t2 = assign2.get(k) ?? null;
          totalRowParts++;
          totalHours = round2(totalHours + hP);
          if (t1 === t2) {
            matchingRowParts++;
            matchingHours = round2(matchingHours + hP);
          } else {
            diffs.push({
              discipline: lr.discipline_name,
              group_code: lr.group_code || '—',
              part: 'Практ./Лаб./Проч.',
              hours: hP,
              v1_teacher: t1 ? (tMap.get(Number(t1)) || `#${t1}`) : '—',
              v2_teacher: t2 ? (tMap.get(Number(t2)) || `#${t2}`) : '—',
            });
          }
        }
      }

      const teacherDiffs = activeTeachers.map((t) => {
        const l1 = stats1.loads.get(Number(t.id))?.total || 0;
        const l2 = stats2.loads.get(Number(t.id))?.total || 0;
        return {
          full_name: t.full_name,
          v1_hours: l1,
          v2_hours: l2,
          diff: round2(l1 - l2),
        };
      });

      const metricsFor = (units, st) => {
        let tot = 0, ass = 0, over = 0, under = 0;
        const fills = [];
        for (const u of units) {
          tot = round2(tot + u.hours);
          if (u.teacher_id) ass = round2(ass + u.hours);
        }
        for (const t of activeTeachers) {
          const l = st.loads.get(Number(t.id))?.total || 0;
          const n = st.norms.get(Number(t.id));
          if (l > n.max + 0.01) over++;
          if (l < n.min - 0.01) under++;
          if (n.norm > 0) fills.push((l / n.norm) * 100);
        }
        return {
          pctAssigned: tot > 0 ? round2((ass / tot) * 100) : 0,
          overloads: over,
          underloads: under,
          fillStd: stdDev(fills),
        };
      };

      const m1 = metricsFor(units1, stats1);
      const m2 = metricsFor(units2, stats2);
      const matchPct = totalHours > 0 ? round2((matchingHours / totalHours) * 100) : 0;

      return {
        columns: [
          { key: 'full_name', label: 'Преподаватель' },
          { key: 'v1_hours', label: `${base1.variant.name} (ч)`, align: 'right' },
          { key: 'v2_hours', label: `${base2.variant.name} (ч)`, align: 'right' },
          { key: 'diff', label: 'Разница (ч)', align: 'right' },
        ],
        rows: teacherDiffs,
        totals: {
          full_name: `Совпадение назначений: ${matchPct}% (${matchingRowParts}/${totalRowParts} ед.)`,
          v1_hours: round2(teacherDiffs.reduce((s, r) => s + r.v1_hours, 0)),
          v2_hours: round2(teacherDiffs.reduce((s, r) => s + r.v2_hours, 0)),
          diff: round2(teacherDiffs.reduce((s, r) => s + r.diff, 0)),
        },
        meta: {
          variant: base1.variant,
          compareVariant: base2.variant,
          metrics: { v1: m1, v2: m2 },
          matchPct,
          diffs: diffs.slice(0, 150),
        },
      };
    },
  },
  {
    id: 'uv',
    titleKey: 'rep.uv',
    params: ['variant'],
    build(params) {
      const base = loadVariantBase(Number(params.variant));
      const teacherMap = new Map(base.teachers.map((t) => [Number(t.id), t.full_name]));
      const assignMap = new Map();
      for (const a of base.assignments) assignMap.set(`${a.load_row_id}:${a.part}`, a);

      const uvRows = base.loadRows.filter((r) => r.is_uv || String(r.group_code || '').startsWith('УВ-'));
      const rows = uvRows.map((r) => {
        const aL = assignMap.get(`${r.id}:L`);
        const aP = assignMap.get(`${r.id}:P`);
        const tNames = [...new Set([aL?.teacher_id, aP?.teacher_id].filter(Boolean).map((id) => teacherMap.get(Number(id))))].join(', ') || 'Не распр.';
        return {
          semester: r.semester === 1 ? 'I сем.' : 'II сем.',
          discipline: r.discipline_name,
          course: r.course ?? '',
          group_code: r.group_code,
          lang: r.lang,
          students: r.students,
          h_lecture: r.h_lecture,
          h_practice: round2(r.h_practice + r.h_studio),
          h_lab: r.h_lab,
          h_exam: r.h_exam,
          h_other: round2(r.h_total - r.h_lecture - r.h_practice - r.h_studio - r.h_lab - r.h_exam),
          h_total: r.h_total,
          teacher: tNames,
        };
      });

      return {
        columns: [
          { key: 'semester', label: 'Сем.' },
          { key: 'discipline', label: 'Дисциплина' },
          { key: 'course', label: 'Курс', align: 'right' },
          { key: 'group_code', label: 'Группа УВ' },
          { key: 'lang', label: 'Язык' },
          { key: 'students', label: 'Студ.', align: 'right' },
          { key: 'h_lecture', label: 'Лек.', align: 'right' },
          { key: 'h_practice', label: 'Практ.', align: 'right' },
          { key: 'h_lab', label: 'Лаб.', align: 'right' },
          { key: 'h_exam', label: 'Экз.', align: 'right' },
          { key: 'h_other', label: 'Иные', align: 'right' },
          { key: 'h_total', label: 'Итого', align: 'right' },
          { key: 'teacher', label: 'Преподаватель' },
        ],
        rows,
        totals: {
          semester: 'ИТОГО УВ',
          discipline: `${rows.length} строк`,
          course: '', group_code: '', lang: '', students: '',
          h_lecture: round2(rows.reduce((s, r) => s + r.h_lecture, 0)),
          h_practice: round2(rows.reduce((s, r) => s + r.h_practice, 0)),
          h_lab: round2(rows.reduce((s, r) => s + r.h_lab, 0)),
          h_exam: round2(rows.reduce((s, r) => s + r.h_exam, 0)),
          h_other: round2(rows.reduce((s, r) => s + r.h_other, 0)),
          h_total: round2(rows.reduce((s, r) => s + r.h_total, 0)),
          teacher: '',
        },
        meta: { variant: base.variant },
      };
    },
  },
  {
    id: 'vacancies',
    titleKey: 'rep.vacancies',
    params: ['variant'],
    build(params) {
      const base = loadVariantBase(Number(params.variant));
      const units = buildStoredUnits(base);
      const baseNorm = Number(base.settings.baseNorm || 680);

      let unSem1 = 0, unSem2 = 0;
      const byLang = new Map();
      for (const u of units) {
        if (u.teacher_id) continue;
        if (u.semester === 1) unSem1 = round2(unSem1 + u.hours);
        else unSem2 = round2(unSem2 + u.hours);
        const lang = u.lang || 'RU';
        if (!byLang.has(lang)) byLang.set(lang, { sem1: 0, sem2: 0, total: 0 });
        const rec = byLang.get(lang);
        if (u.semester === 1) rec.sem1 = round2(rec.sem1 + u.hours);
        else rec.sem2 = round2(rec.sem2 + u.hours);
        rec.total = round2(rec.total + u.hours);
      }

      const activeTeachers = base.teachers.filter((t) => t.active !== 0);
      const { loads, norms } = computeTeacherLoadsFromUnits(units, activeTeachers, base.settings);
      let freeCapacity = 0;
      for (const t of activeTeachers) {
        const l = loads.get(Number(t.id))?.total || 0;
        const n = norms.get(Number(t.id));
        if (l < n.norm) freeCapacity = round2(freeCapacity + (n.norm - l));
      }

      const calcRateLabel = (hours) => {
        if (hours <= 0) return '0 ставок';
        const r = Math.ceil((hours / baseNorm) / 0.25) * 0.25;
        return `вакансия ${r.toFixed(2).replace('.', ',')} ставки`;
      };

      const rows = [...byLang.entries()].map(([lang, d]) => ({
        scope: `Язык обучения: ${lang}`,
        sem1: d.sem1,
        sem2: d.sem2,
        total: d.total,
        vacancy_rate: calcRateLabel(d.total),
        note: `Базовая ставка = ${baseNorm} ч`,
      }));

      const totalUnassigned = round2(unSem1 + unSem2);
      return {
        columns: [
          { key: 'scope', label: 'Разрез' },
          { key: 'sem1', label: 'I семестр (ч)', align: 'right' },
          { key: 'sem2', label: 'II семестр (ч)', align: 'right' },
          { key: 'total', label: 'Всего нераспр. (ч)', align: 'right' },
          { key: 'vacancy_rate', label: 'Расчёт вакансий' },
          { key: 'note', label: 'Примечание' },
        ],
        rows,
        totals: {
          scope: `ИТОГО нераспределённой нагрузки (резерв ППС: ${freeCapacity} ч)`,
          sem1: unSem1,
          sem2: unSem2,
          total: totalUnassigned,
          vacancy_rate: calcRateLabel(totalUnassigned),
          note: totalUnassigned > freeCapacity ? `Чистый дефицит ≈ ${round2(totalUnassigned - freeCapacity)} ч` : 'Покрывается резервом ППС',
        },
        meta: { variant: base.variant, freeCapacity, totalUnassigned },
      };
    },
  },
  {
    id: 'group-counts',
    titleKey: 'rep.groupCounts',
    params: ['variant'],
    build(params) {
      const base = loadVariantBase(Number(params.variant));
      const units = buildStoredUnits(base).filter((u) => u.kind === 'practice' || u.kind === 'lab');
      const map = new Map();

      for (const u of units) {
        const k = `${u.discipline_id}:${u.semester}:${u.kind}`;
        if (!map.has(k)) {
          map.set(k, {
            discipline: u.discipline_name,
            semester: u.semester === 1 ? 'I сем.' : 'II сем.',
            kind: u.kind === 'lab' ? 'Лабораторные' : 'Практические / Семинары',
            raw_groups: 0,
            sections_count: 0,
            merged_sections: 0,
            total_students: 0,
          });
        }
        const r = map.get(k);
        r.raw_groups += u.row_ids.length;
        r.sections_count += 1;
        if (u.is_section) r.merged_sections += 1;
        r.total_students += u.students;
      }

      const rows = [...map.values()].sort((a, b) => a.discipline.localeCompare(b.discipline));
      return {
        columns: [
          { key: 'discipline', label: 'Дисциплина' },
          { key: 'semester', label: 'Семестр' },
          { key: 'kind', label: 'Вид занятия' },
          { key: 'raw_groups', label: 'Исходных групп', align: 'right' },
          { key: 'sections_count', label: 'Подгрупп / секций (<=36 чел.)', align: 'right' },
          { key: 'merged_sections', label: 'Объединено потоков', align: 'right' },
          { key: 'total_students', label: 'Контингент', align: 'right' },
        ],
        rows,
        totals: {
          discipline: 'ИТОГО',
          semester: '', kind: '',
          raw_groups: rows.reduce((s, r) => s + r.raw_groups, 0),
          sections_count: rows.reduce((s, r) => s + r.sections_count, 0),
          merged_sections: rows.reduce((s, r) => s + r.merged_sections, 0),
          total_students: rows.reduce((s, r) => s + r.total_students, 0),
        },
        meta: { variant: base.variant },
      };
    },
  },
];

const REPORT_MAP = new Map(REPORT_DEFS.map((r) => [r.id, r]));

module.exports = {
  REPORT_DEFS,
  REPORT_MAP,
};
