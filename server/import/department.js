'use strict';

const {
  HOUR_FIELDS,
  round2,
  cellValue,
  num,
  normName,
  normGroup,
  programFromGroup,
  langFromGroup,
} = require('./xlsxUtil');

function detectDepartmentSheet(ws) {
  let hasDisc = false;
  let hasLec = false;
  for (let r = 1; r <= Math.min(25, ws.rowCount); r++) {
    const row = ws.getRow(r);
    const b = String(cellValue(row.getCell(2)) ?? '');
    const h = String(cellValue(row.getCell(8)) ?? '');
    if (b.includes('Пәннің') || b.toLowerCase().includes('наименование')) hasDisc = true;
    if (h.includes('Дәріс') || h.includes('Лекция')) hasLec = true;
  }
  return hasDisc && hasLec;
}

function parseDepartmentSheet(ws) {
  const rows = [];
  const protocol = [];
  const totalsBySemesterLevel = {
    bachelor: { sem1: 0, sem2: 0, total: 0 },
    master: { sem1: 0, sem2: 0, total: 0 },
    doctoral: { sem1: 0, sem2: 0, total: 0 },
  };

  let levelSection = 'bachelor';
  let semester = 1;
  let sectionLang = 'RU';
  let lastDiscipline = '';
  let skipped = 0;
  let hasFio = false;

  // Check if column Y has ФИО header
  for (let r = 1; r <= Math.min(20, ws.rowCount); r++) {
    const row = ws.getRow(r);
    const xVal = String(cellValue(row.getCell(24)) ?? '').toUpperCase();
    const yVal = String(cellValue(row.getCell(25)) ?? '').toUpperCase();
    if (xVal.includes('ФИО') || yVal.includes('ФИО')) {
      hasFio = true;
      break;
    }
  }

  let semAccum = 0;
  let yearAccum = 0;

  for (let r = 1; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const aRaw = cellValue(row.getCell(1));
    const bRaw = cellValue(row.getCell(2));
    const cRaw = cellValue(row.getCell(3));
    const dRaw = cellValue(row.getCell(4));
    const eRaw = cellValue(row.getCell(5));
    const fRaw = cellValue(row.getCell(6));
    const gRaw = cellValue(row.getCell(7));
    const wRaw = cellValue(row.getCell(23));
    const yRaw = hasFio ? cellValue(row.getCell(25)) : null;

    const aStr = aRaw !== null && aRaw !== undefined ? String(aRaw).trim() : '';
    const bStr = bRaw !== null && bRaw !== undefined ? String(bRaw).replace(/\s+/g, ' ').trim() : '';
    const eStr = eRaw !== null && eRaw !== undefined ? normGroup(eRaw) : '';
    const aUpper = aStr.toUpperCase();
    const aLower = aStr.toLowerCase();

    // Stop at department summary block
    if (aUpper.includes('КАФЕДРА ОҚУ ЖҮКТЕМЕСІНІҢ ЕСЕБІ') || aUpper.includes('РАСЧЕТНАЯ УЧЕБНАЯ НАГРУЗКА КАФЕДРЫ')) {
      break;
    }

    // Detect level section transitions
    if (aUpper.includes('МАГИСТРАТУРА') || aUpper.includes('ДОКТОРАНТУРА')) {
      levelSection = 'master';
      semAccum = 0;
      yearAccum = 0;
      lastDiscipline = '';
      continue;
    }
    if (aUpper.includes('КҮНДІЗ ОҚЫТУ') || aUpper.includes('ОЧНАЯ ФОРМА')) {
      levelSection = 'bachelor';
      semAccum = 0;
      yearAccum = 0;
      lastDiscipline = '';
      continue;
    }

    // Detect semester headers (check II before I!)
    if (/II\s*-\s*С\s*Е\s*М\s*Е\s*С\s*Т\s*Р/i.test(aStr)) {
      semester = 2;
      semAccum = 0;
      lastDiscipline = '';
      continue;
    }
    if (/I\s*-\s*С\s*Е\s*М\s*Е\s*С\s*Т\s*Р/i.test(aStr)) {
      semester = 1;
      semAccum = 0;
      lastDiscipline = '';
      continue;
    }

    // Detect language section headers
    if (aLower.includes('қазақ және орыс') || aLower.includes('казахский и русский')) {
      sectionLang = 'MIXED';
      continue;
    }
    if (aLower.includes('қазақ тілінде оқыту') && !aLower.includes('барлығы')) {
      sectionLang = 'KZ';
      continue;
    }
    if (aLower.includes('орыс тілінде оқыту') && !aLower.includes('барлығы')) {
      sectionLang = 'RU';
      continue;
    }

    // Skip title/header/numbering rows
    if (
      aStr === '№' ||
      (aStr === '1' && String(bRaw ?? '').trim() === '2') ||
      bStr.startsWith('Пәннің және басқа') ||
      String(wRaw ?? '').includes('БАРЛЫҒЫ') ||
      aUpper === 'ОҚУ ЖЫЛЫ' ||
      aUpper.includes('УНИВЕРСИТЕТІ') ||
      aUpper.includes('ТҰРАН-АСТАНА') ||
      aUpper.includes('АМЖД ДИРЕКТОРЫ') ||
      aUpper === 'БЕКІТЕМІН'
    ) {
      continue;
    }

    // Subtotal / Total rows: check against accumulators
    if (/барлығы|бойынша|итого/i.test(aStr)) {
      const sheetW = round2(num(wRaw));
      if (aLower.includes('семестр бойынша')) {
        if (sheetW > 0 && Math.abs(sheetW - semAccum) > 0.05) {
          protocol.push({
            row: r,
            severity: 'warning',
            code: 'SHEET_SUBTOTAL_MISMATCH',
            message: `Строка ${r}: промежуточный итог в файле ${sheetW}, по строкам ${round2(semAccum)}`,
          });
        }
        semAccum = 0;
      } else if (aLower.includes('жылы бойынша')) {
        if (sheetW > 0 && Math.abs(sheetW - yearAccum) > 0.05) {
          protocol.push({
            row: r,
            severity: 'warning',
            code: 'SHEET_SUBTOTAL_MISMATCH',
            message: `Строка ${r}: годовой итог в файле ${sheetW}, по строкам ${round2(yearAccum)}`,
          });
        }
        yearAccum = 0;
      }
      continue;
    }

    // Check if row is empty
    const hObj = {};
    let hasBadHour = false;
    for (let i = 0; i < HOUR_FIELDS.length; i++) {
      const val = num(row.getCell(8 + i));
      if (val < 0) hasBadHour = true;
      hObj[HOUR_FIELDS[i]] = round2(Math.max(0, val));
    }
    const hTotal = round2(HOUR_FIELDS.reduce((acc, f) => acc + hObj[f], 0));
    const srcTotal = wRaw !== null && wRaw !== undefined && wRaw !== '' ? round2(num(wRaw)) : hTotal;

    // Completely blank row
    if (!bStr && !eStr && hTotal === 0 && srcTotal === 0) {
      continue;
    }

    // Unlabeled subtotal row (e.g. row 687: B empty AND group empty, but W has sum)
    if (!bStr && !eStr) {
      protocol.push({
        row: r,
        severity: 'info',
        code: 'UNLABELED_SUBTOTAL_SKIPPED',
        message: `Строка ${r}: пустые поля дисциплины и группы (итого ${srcTotal}), пропущена как промежуточный итог`,
      });
      skipped++;
      continue;
    }

    if (hasBadHour) {
      protocol.push({
        row: r,
        severity: 'error',
        code: 'NEGATIVE_HOURS',
        message: `Строка ${r}: отрицательные часы`,
      });
      skipped++;
      continue;
    }

    // Discipline resolution (continuation rows require non-empty group E)
    let discipline = bStr;
    if (!discipline) {
      if (eStr && lastDiscipline) {
        discipline = lastDiscipline;
      } else {
        protocol.push({
          row: r,
          severity: 'error',
          code: 'MISSING_DISCIPLINE',
          message: `Строка ${r}: не указано наименование дисциплины`,
        });
        skipped++;
        continue;
      }
    } else {
      lastDiscipline = discipline;
    }

    if (hTotal === 0) {
      protocol.push({
        row: r,
        severity: 'info',
        code: 'ZERO_HOURS',
        message: `Строка ${r}: нулевой объём часов (${discipline}, ${eStr || 'без группы'}), пропущена`,
      });
      skipped++;
      continue;
    }

    if (wRaw !== null && wRaw !== undefined && wRaw !== '' && Math.abs(srcTotal - hTotal) > 0.05) {
      protocol.push({
        row: r,
        severity: 'warning',
        code: 'TOTAL_MISMATCH',
        message: `Строка ${r}: расхождение суммы по видам (${hTotal}) и графы «Итого» (${srcTotal})`,
      });
    }

    // Level per row (doctoral groups start with Д-; only elevate within master/doctoral section or if 3-part МН-/МП- prefix)
    let rowLevel = levelSection;
    if (/^Д-/i.test(eStr)) rowLevel = 'doctoral';
    else if (levelSection === 'master' && /^(МН|МП)-/i.test(eStr)) rowLevel = 'master';

    // Language per row
    const fLang = String(fRaw ?? '').trim().toUpperCase();
    let lang = '';
    if (['KZ', 'RU', 'EN'].includes(fLang)) {
      lang = fLang;
    } else if (sectionLang === 'KZ' || sectionLang === 'RU') {
      lang = sectionLang;
    } else {
      lang = langFromGroup(eStr) || 'RU';
    }

    const discLower = discipline.toLowerCase();
    const langReq = discLower.includes('ағылшын') || discLower.includes('английск') ? 'EN' : null;
    const students = gRaw !== null && gRaw !== undefined && gRaw !== '' ? Math.round(num(gRaw)) : 0;
    const credits = cRaw !== null && cRaw !== undefined && cRaw !== '' ? round2(num(cRaw)) : null;
    const course = dRaw !== null && dRaw !== undefined && dRaw !== '' ? Math.round(num(dRaw)) : null;
    const program = programFromGroup(eStr);
    const isUv = eStr.startsWith('УВ-') ? 1 : 0;

    // Also check if yRaw is valid string (cellValue converts #REF! -> null)
    const rawTeacher = yRaw !== null && yRaw !== undefined ? String(yRaw).trim() : null;
    if (rawTeacher) hasFio = true;

    const item = {
      src_row: r,
      semester,
      level: rowLevel,
      form: 'очная',
      lang,
      lang_required: langReq,
      program,
      department: 'Ақпараттық технологиялар',
      discipline,
      discipline_key: normName(discipline),
      code: '',
      course,
      credits,
      group_code: eStr,
      students,
      is_uv: isUv,
      stream: '',
      note: '',
      ...hObj,
      h_total: hTotal,
      src_total: srcTotal,
      teacher_raw: rawTeacher || null,
    };

    rows.push(item);

    semAccum = round2(semAccum + hTotal);
    yearAccum = round2(yearAccum + hTotal);

    totalsBySemesterLevel[rowLevel][semester === 1 ? 'sem1' : 'sem2'] = round2(
      totalsBySemesterLevel[rowLevel][semester === 1 ? 'sem1' : 'sem2'] + hTotal
    );
    totalsBySemesterLevel[rowLevel].total = round2(totalsBySemesterLevel[rowLevel].total + hTotal);
  }

  return {
    rows,
    protocol,
    errors: protocol.filter((p) => p.severity === 'error'),
    warnings: protocol.filter((p) => p.severity === 'warning'),
    skipped,
    hasFio,
    totalsBySemesterLevel,
  };
}

module.exports = {
  detectDepartmentSheet,
  parseDepartmentSheet,
};
