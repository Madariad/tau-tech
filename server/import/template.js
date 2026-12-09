'use strict';

const { cellValue, num, round2, normName, normGroup, programFromGroup, langFromGroup, HOUR_FIELDS } = require('./xlsxUtil');

const TEMPLATE_COLUMNS = [
  { key: 'year', header: 'Учебный год', required: false },
  { key: 'semester', header: 'Семестр', required: true },
  { key: 'program', header: 'Образовательная программа', required: false },
  { key: 'department', header: 'Кафедра', required: false },
  { key: 'code', header: 'Код дисциплины', required: false },
  { key: 'discipline', header: 'Наименование дисциплины', required: true },
  { key: 'level', header: 'Уровень обучения', required: false },
  { key: 'course', header: 'Курс', required: false },
  { key: 'lang', header: 'Язык обучения', required: false },
  { key: 'group_code', header: 'Группа', required: false },
  { key: 'students', header: 'Контингент', required: false },
  { key: 'form', header: 'Форма обучения', required: false },
  { key: 'stream', header: 'Поток', required: false },
  { key: 'note', header: 'Примечание', required: false },
  { key: 'h_lecture', header: 'Лекции', required: false },
  { key: 'h_practice', header: 'Практические занятия', required: false },
  { key: 'h_studio', header: 'Студийные занятия', required: false },
  { key: 'h_lab', header: 'Лабораторные занятия', required: false },
  { key: 'h_office', header: 'СРСП / Офисные часы', required: false },
  { key: 'h_exam', header: 'Прием экзаменов / РК', required: false },
  { key: 'h_prereq', header: 'Пререквизиты', required: false },
  { key: 'h_written', header: 'Письменные работы', required: false },
  { key: 'h_coursework', header: 'Руководство курсовыми', required: false },
  { key: 'h_practice_lead', header: 'Руководство практикой', required: false },
  { key: 'h_diploma', header: 'Руководство дипломными', required: false },
  { key: 'h_review', header: 'Рецензирование', required: false },
  { key: 'h_master', header: 'Руководство магистерскими', required: false },
  { key: 'h_doctoral', header: 'Руководство докторскими', required: false },
  { key: 'h_commission', header: 'ГЭК / АК', required: false },
];

const EXTRA_FIELDS = [
  { key: 'credits', header: 'Кредиты', required: false },
  { key: 'kind', header: 'Вид занятия', required: false },
  { key: 'hours_single', header: 'Объем часов', required: false },
  { key: 'src_total', header: 'Итого часов', required: false },
];

const FIELDS = [...TEMPLATE_COLUMNS, ...EXTRA_FIELDS];

const SYNONYMS = {
  year: ['учебный год', 'оқу жылы', 'год', 'year'],
  semester: ['семестр', 'сем', 'semester'],
  program: ['образовательная программа', 'оп', 'білім беру бағдарламасы', 'program'],
  department: ['кафедра', 'department'],
  code: ['код дисциплины', 'пән коды', 'код', 'code'],
  discipline: ['наименование дисциплины', 'дисциплина', 'пәннің атауы', 'пән', 'название', 'discipline'],
  level: ['уровень обучения', 'уровень', 'оқу деңгейі', 'level'],
  course: ['курс', 'course'],
  credits: ['кредиты', 'количество кредитов', 'кредиттер саны', 'credits'],
  lang: ['язык обучения', 'язык', 'оқыту тілі', 'lang'],
  group_code: ['группа', 'академическая группа', 'топ', 'топтың шифры', 'group'],
  students: ['контингент', 'число обучающихся', 'количество обучающихся', 'білім алушылардың саны', 'студенты', 'students'],
  form: ['форма обучения', 'оқу түрі', 'форма', 'form'],
  stream: ['поток', 'ағын', 'stream'],
  note: ['примечание', 'ескерту', 'note'],
  kind: ['вид занятия', 'сабақ түрі', 'kind'],
  hours_single: ['объем часов', 'часы', 'сағат саны', 'hours'],
  src_total: ['итого', 'барлығы', 'всего', 'total'],
  h_lecture: ['лекции', 'лекция', 'дәріс', 'lecture'],
  h_practice: ['практические занятия', 'практика', 'практическое занятие', 'тәжірибелік сабақ', 'семинар', 'practice'],
  h_studio: ['студийные занятия', 'студия', 'студийное занятие', 'студиялық сабақ', 'studio'],
  h_lab: ['лабораторные занятия', 'лабораторная работа', 'лабораторное занятие', 'зертханалық сабақ', 'lab'],
  h_office: ['срсп', 'офисные часы', 'осөж', 'омөж', 'одөж', 'срсп / офисные часы', 'проведение офисных часов', 'office'],
  h_exam: ['экзамен', 'прием экзаменов', 'емтихан', 'рубежный контроль', 'зачет', 'exam'],
  h_prereq: ['пререквизиты', 'дисциплины пререквизиты', 'prereq'],
  h_written: ['письменные работы', 'жазбаша жұмыс', 'written'],
  h_coursework: ['курсовые', 'руководство курсовыми', 'курстық жұмыс', 'coursework'],
  h_practice_lead: ['руководство практикой', 'тәжірибені жетекшілік ету', 'practice_lead'],
  h_diploma: ['дипломные', 'руководство дипломными', 'дипломдық жұмыс', 'эдвайзер', 'diploma'],
  h_review: ['рецензирование', 'сын-пікір', 'review'],
  h_master: ['магистерские', 'руководство магистерскими', 'магистерлік диссертация', 'master'],
  h_doctoral: ['докторские', 'руководство докторскими', 'докторлық диссертация', 'doctoral'],
  h_commission: ['гэк', 'ак', 'гэк / ак', 'мек', 'аттестационные комиссии', 'commission'],
};

function normHdr(s) {
  return String(s || '').normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();
}

function autoMapping(headers) {
  const mapping = {};
  const usedCols = new Set();
  for (const field of FIELDS) {
    const syns = SYNONYMS[field.key] || [normHdr(field.header)];
    let bestCol = null;
    for (let i = 0; i < headers.length; i++) {
      if (usedCols.has(i)) continue;
      const h = normHdr(headers[i]);
      if (!h) continue;
      if (syns.some((s) => h === s)) {
        bestCol = i + 1;
        break;
      }
    }
    if (!bestCol) {
      for (let i = 0; i < headers.length; i++) {
        if (usedCols.has(i)) continue;
        const h = normHdr(headers[i]);
        if (!h) continue;
        if (syns.some((s) => h.includes(s) || (s.length >= 4 && s.includes(h)))) {
          bestCol = i + 1;
          break;
        }
      }
    }
    if (bestCol) {
      mapping[field.key] = bestCol;
      usedCols.add(bestCol - 1);
    }
  }
  return mapping;
}

function parseLevel(val) {
  const s = normHdr(val);
  if (s.includes('магист') || s.startsWith('мн') || s.startsWith('мп')) return 'master';
  if (s.includes('докт') || s.startsWith('д-') || s.includes('phd')) return 'doctoral';
  return 'bachelor';
}

function parseLang(val, groupCode) {
  const s = String(val || '').trim().toUpperCase();
  if (s === 'KZ' || s.includes('КАЗ') || s.includes('ҚАЗ')) return 'KZ';
  if (s === 'RU' || s.includes('РУС') || s.includes('ОРЫС')) return 'RU';
  if (s === 'EN' || s.includes('АНГ') || s.includes('АҒЫЛ')) return 'EN';
  return langFromGroup(groupCode) || 'RU';
}

function parseSemester(val) {
  if (typeof val === 'number') return val === 2 ? 2 : val === 1 ? 1 : null;
  const s = normHdr(val);
  if (s === '1' || s === 'i' || s.startsWith('1-') || s.includes('перв')) return 1;
  if (s === '2' || s === 'ii' || s.startsWith('2-') || s.includes('втор')) return 2;
  return null;
}

function mapSingleKind(kindVal, hoursVal) {
  const k = normHdr(kindVal);
  const h = round2(num(hoursVal));
  const out = {};
  for (const f of HOUR_FIELDS) out[f] = 0;
  if (h <= 0) return out;
  if (k.includes('лекц') || k.includes('дәріс')) out.h_lecture = h;
  else if (k.includes('лаб') || k.includes('зерт')) out.h_lab = h;
  else if (k.includes('студ')) out.h_studio = h;
  else if (k.includes('практ') || k.includes('семин') || k.includes('тәжір')) out.h_practice = h;
  else if (k.includes('экз') || k.includes('зачет') || k.includes('емтих')) out.h_exam = h;
  else if (k.includes('курс')) out.h_coursework = h;
  else if (k.includes('диплом')) out.h_diploma = h;
  else if (k.includes('магист')) out.h_master = h;
  else if (k.includes('докт')) out.h_doctoral = h;
  else if (k.includes('гэк') || k.includes('мек')) out.h_commission = h;
  else if (k.includes('офис') || k.includes('срсп') || k.includes('осөж')) out.h_office = h;
  else out.h_practice = h;
  return out;
}

function parseTemplateSheet(ws, customMapping = null) {
  const headerRow = ws.getRow(1);
  const maxCol = Math.max(ws.columnCount || 30, 35);
  const headers = [];
  for (let c = 1; c <= maxCol; c++) {
    const v = cellValue(headerRow.getCell(c));
    headers.push(v !== null && v !== undefined ? String(v).trim() : '');
  }
  while (headers.length > 0 && !headers[headers.length - 1]) headers.pop();

  const mapping = customMapping && Object.keys(customMapping).length > 0 ? customMapping : autoMapping(headers);
  const protocol = [];
  const rows = [];
  const totalsBySemesterLevel = {
    bachelor: { sem1: 0, sem2: 0, total: 0 },
    master: { sem1: 0, sem2: 0, total: 0 },
    doctoral: { sem1: 0, sem2: 0, total: 0 },
  };
  let skipped = 0;

  const getCol = (row, key) => {
    const col = Number(mapping[key]);
    if (!col || col < 1) return null;
    return cellValue(row.getCell(col));
  };

  for (let r = 2; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const discRaw = getCol(row, 'discipline');
    const groupRaw = getCol(row, 'group_code');
    if ((discRaw === null || String(discRaw).trim() === '') && (groupRaw === null || String(groupRaw).trim() === '')) {
      continue;
    }

    const discipline = String(discRaw || '').replace(/\s+/g, ' ').trim();
    if (!discipline) {
      protocol.push({ row: r, severity: 'error', code: 'MISSING_DISCIPLINE', message: `Строка ${r}: не указана дисциплина` });
      skipped++;
      continue;
    }

    const sem = parseSemester(getCol(row, 'semester'));
    if (!sem) {
      protocol.push({ row: r, severity: 'error', code: 'INVALID_SEMESTER', message: `Строка ${r}: некорректный семестр` });
      skipped++;
      continue;
    }

    const groupCode = normGroup(groupRaw || '');
    const level = parseLevel(getCol(row, 'level') || groupCode);
    const lang = parseLang(getCol(row, 'lang'), groupCode);
    const studentsRaw = getCol(row, 'students');
    const students = studentsRaw !== null && studentsRaw !== '' ? Math.round(num(studentsRaw)) : 0;
    if (groupCode && studentsRaw !== null && studentsRaw !== '' && (!Number.isFinite(Number(studentsRaw)) || Number(studentsRaw) < 0)) {
      protocol.push({ row: r, severity: 'warning', code: 'INVALID_STUDENTS', message: `Строка ${r}: некорректный контингент` });
    }

    let hoursObj = {};
    let hasBadHour = false;
    for (const f of HOUR_FIELDS) {
      const raw = getCol(row, f);
      const val = num(raw);
      if (val < 0) hasBadHour = true;
      hoursObj[f] = round2(Math.max(0, val));
    }

    if (hasBadHour) {
      protocol.push({ row: r, severity: 'error', code: 'NEGATIVE_HOURS', message: `Строка ${r}: отрицательные часы` });
      skipped++;
      continue;
    }

    let hTotal = round2(HOUR_FIELDS.reduce((acc, f) => acc + hoursObj[f], 0));
    if (hTotal === 0 && mapping.hours_single) {
      hoursObj = mapSingleKind(getCol(row, 'kind'), getCol(row, 'hours_single'));
      hTotal = round2(HOUR_FIELDS.reduce((acc, f) => acc + hoursObj[f], 0));
    }

    if (hTotal === 0) {
      protocol.push({ row: r, severity: 'info', code: 'ZERO_HOURS', message: `Строка ${r}: 0 часов (${discipline}), пропущена` });
      skipped++;
      continue;
    }

    const srcTotalRaw = getCol(row, 'src_total');
    const srcTotal = srcTotalRaw !== null && srcTotalRaw !== '' ? round2(num(srcTotalRaw)) : hTotal;
    if (srcTotalRaw !== null && srcTotalRaw !== '' && Math.abs(srcTotal - hTotal) > 0.05) {
      protocol.push({
        row: r,
        severity: 'warning',
        code: 'TOTAL_MISMATCH',
        message: `Строка ${r}: расхождение суммы (${hTotal} vs итого ${srcTotal})`,
      });
    }

    const discLower = discipline.toLowerCase();
    const langReq = discLower.includes('ағылшын') || discLower.includes('английск') ? 'EN' : null;
    const program = String(getCol(row, 'program') || programFromGroup(groupCode) || '').trim();
    const department = String(getCol(row, 'department') || 'Ақпараттық технологиялар').trim();
    const code = String(getCol(row, 'code') || '').trim();
    const courseRaw = getCol(row, 'course');
    const course = courseRaw !== null && courseRaw !== '' ? Math.round(num(courseRaw)) : null;
    const creditsRaw = getCol(row, 'credits');
    const credits = creditsRaw !== null && creditsRaw !== '' ? round2(num(creditsRaw)) : null;
    const form = String(getCol(row, 'form') || 'очная').trim();
    const stream = String(getCol(row, 'stream') || '').trim();
    const note = String(getCol(row, 'note') || '').trim();
    const isUv = groupCode.startsWith('УВ-') ? 1 : 0;

    const item = {
      src_row: r,
      semester: sem,
      level,
      form,
      lang,
      lang_required: langReq,
      program,
      department,
      discipline,
      discipline_key: normName(discipline),
      code,
      course,
      credits,
      group_code: groupCode,
      students,
      is_uv: isUv,
      stream,
      note,
      ...hoursObj,
      h_total: hTotal,
      src_total: srcTotal,
    };

    rows.push(item);
    totalsBySemesterLevel[level][sem === 1 ? 'sem1' : 'sem2'] = round2(
      totalsBySemesterLevel[level][sem === 1 ? 'sem1' : 'sem2'] + hTotal
    );
    totalsBySemesterLevel[level].total = round2(totalsBySemesterLevel[level].total + hTotal);
  }

  return {
    rows,
    headers,
    mapping,
    fields: FIELDS,
    protocol,
    errors: protocol.filter((p) => p.severity === 'error'),
    warnings: protocol.filter((p) => p.severity === 'warning'),
    skipped,
    totalsBySemesterLevel,
  };
}

module.exports = {
  TEMPLATE_COLUMNS,
  FIELDS,
  autoMapping,
  parseTemplateSheet,
};
