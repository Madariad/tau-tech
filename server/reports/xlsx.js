'use strict';

const ExcelJS = require('exceljs');
const { round2 } = require('../norms');

async function buildGenericReportXlsx(reportDef, data) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Отчет');

  ws.addRow([`АИС «Академическая нагрузка» — Отчёт: ${reportDef.id}`]);
  ws.getRow(1).font = { bold: true, size: 13 };
  if (data.meta?.variant) {
    ws.addRow([`Вариант: ${data.meta.variant.name} (v${data.meta.variant.version}) | Статус: ${data.meta.variant.status}`]);
  }
  ws.addRow([]);

  const hdrRow = ws.addRow(data.columns.map((c) => c.label));
  hdrRow.font = { bold: true };
  hdrRow.eachCell((cell) => {
    cell.border = { top: { style: 'thin' }, bottom: { style: 'double' } };
  });

  for (const r of data.rows) {
    const row = ws.addRow(data.columns.map((c) => r[c.key] ?? ''));
    row.eachCell((cell, colNum) => {
      const colDef = data.columns[colNum - 1];
      if (colDef?.align === 'right' && typeof cell.value === 'number') {
        cell.alignment = { horizontal: 'right' };
      }
      cell.border = { bottom: { style: 'thin', color: { argb: 'FFD6CDB9' } } };
    });
  }

  if (data.totals && Object.keys(data.totals).length > 0) {
    const totRow = ws.addRow(data.columns.map((c) => data.totals[c.key] ?? ''));
    totRow.font = { bold: true };
    totRow.eachCell((cell) => {
      cell.border = { top: { style: 'double' }, bottom: { style: 'thin' } };
    });
  }

  ws.columns.forEach((col, i) => {
    const len = data.columns[i]?.label?.length || 14;
    col.width = Math.max(12, Math.min(42, len + 6));
  });

  return Buffer.from(await wb.xlsx.writeBuffer());
}

async function buildIndividualFormXlsx(data) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Инд.нагрузка');
  const { teacher, normInfo, rawRows = [], variant } = data.meta || {};

  ws.getCell('Q1').value = 'БЕКІТЕМІН / УТВЕРЖДАЮ';
  ws.getCell('Q2').value = 'Бірінші проректор / Первый проректор';
  ws.getCell('Q3').value = '____________';
  ws.getCell('A5').value = `Индивидуальная нагрузка ППС — ${variant?.name || ''} (v${variant?.version || 1})`;
  ws.getCell('A5').font = { bold: true, size: 12 };

  const degStr = teacher?.degree || '-';
  const titStr = teacher?.title || '-';
  const posStr = teacher?.position || '-';
  ws.getCell('A7').value = 1;
  ws.getCell('B7').value = `Оқытушы / Преподаватель: ${teacher?.full_name || ''}`;
  ws.getCell('F7').value = `Ғылыми дәрежесі: ${degStr}`;
  ws.getCell('M7').value = `Ғылыми атағы: ${titStr}`;
  ws.getCell('S7').value = `Лауазымы: ${posStr} (ставка ${normInfo?.effectiveRate || 1}, норма ${normInfo?.norm || 680} ч)`;

  const headersTop = [
    '№',
    'Пәннің және басқа оқу жүктемелерінің атауы (Наименование дисциплин и других учебных нагрузок)',
    'Кредиттер саны (кредиты)',
    'Курс',
    'Топтың шифры (группа)',
    'Оқыту тілі (KZ/RU/EN)',
    'Білім алушылар саны (контингент)',
    'Оқу жұмысы түрлері бойынша жүктеме сағаттарының саны (часы по видам учебной работы)',
    ...Array(14).fill(''),
    'БАРЛЫҒЫ (ИТОГО)',
  ];
  const headersSub = [
    '', '', '', '', '', '', '',
    'Дәріс (Лекция)',
    'Тәжірибелік (Практика)',
    'Студиялық (Студия)',
    'Зертханалық (Лаб.)',
    'ОСӨЖ / Офисные часы',
    'Емтихан / РК',
    'Пререквизиты',
    'Жазбаша жұмыс',
    'Курстық жұмыс',
    'Практика жетекш.',
    'Дипломдық / Эдвайзер',
    'Сын-пікір (Реценз.)',
    'Магистрлік дисс.',
    'Докторлық дисс.',
    'МЕК, АК (ГЭК, АК)',
    '',
  ];

  ws.addRow(headersTop); // row 8
  ws.addRow(headersSub); // row 9
  ws.addRow(Array.from({ length: 23 }, (_, i) => i + 1)); // row 10

  for (let c = 1; c <= 7; c++) ws.mergeCells(8, c, 9, c);
  ws.mergeCells(8, 8, 8, 22);
  ws.mergeCells(8, 23, 9, 23);

  for (const rNum of [8, 9, 10]) {
    ws.getRow(rNum).font = { bold: true, size: 9 };
    ws.getRow(rNum).alignment = { wrapText: true, vertical: 'middle', horizontal: 'center' };
  }

  const writeSemesterBlock = (semNum, label) => {
    const semHdr = ws.addRow([label]);
    semHdr.font = { bold: true };
    const semRows = rawRows.filter((r) => r.semester === semNum);
    const sums = Array(15).fill(0);
    let idx = 1;
    let totalSem = 0;

    for (const r of semRows) {
      const vals = [
        r.hasL ? Number(r.h_lecture || 0) : 0,
        r.hasP ? Number(r.h_practice || 0) : 0,
        r.hasP ? Number(r.h_studio || 0) : 0,
        r.hasP ? Number(r.h_lab || 0) : 0,
        r.hasP ? Number(r.h_office || 0) : 0,
        r.hasP ? Number(r.h_exam || 0) : 0,
        r.hasP ? Number(r.h_prereq || 0) : 0,
        r.hasP ? Number(r.h_written || 0) : 0,
        r.hasP ? Number(r.h_coursework || 0) : 0,
        r.hasP ? Number(r.h_practice_lead || 0) : 0,
        r.hasP ? Number(r.h_diploma || 0) : 0,
        r.hasP ? Number(r.h_review || 0) : 0,
        r.hasP ? Number(r.h_master || 0) : 0,
        r.hasP ? Number(r.h_doctoral || 0) : 0,
        r.hasP ? Number(r.h_commission || 0) : 0,
      ];
      const rowTot = round2(vals.reduce((a, b) => a + b, 0));
      for (let i = 0; i < 15; i++) sums[i] = round2(sums[i] + vals[i]);
      totalSem = round2(totalSem + rowTot);
      ws.addRow([
        idx++,
        r.discipline_name,
        r.credits ?? '',
        r.course ?? '',
        r.group_code || '',
        r.lang || '',
        r.students || 0,
        ...vals,
        rowTot,
      ]);
    }
    const subRow = ws.addRow([
      `${semNum === 1 ? 'I' : 'II'} семестр бойынша - барлығы`,
      '', '', '', '', '', '',
      ...sums,
      totalSem,
    ]);
    subRow.font = { bold: true };
    return { sums, totalSem };
  };

  const s1 = writeSemesterBlock(1, 'I - С Е М Е С Т Р');
  const s2 = writeSemesterBlock(2, 'II - С Е М Е С Т Р');

  ws.addRow(['ОҚУ ЖЫЛЫ']).font = { bold: true };
  const yrSums = s1.sums.map((v, i) => round2(v + s2.sums[i]));
  const yrRow = ws.addRow([
    'Оқу жылы бойынша - барлығы',
    '', '', '', '', '', '',
    ...yrSums,
    round2(s1.totalSem + s2.totalSem),
  ]);
  yrRow.font = { bold: true };

  ws.getColumn(1).width = 6;
  ws.getColumn(2).width = 44;
  ws.getColumn(5).width = 16;
  for (let c = 8; c <= 23; c++) ws.getColumn(c).width = 11;

  return Buffer.from(await wb.xlsx.writeBuffer());
}

module.exports = {
  buildGenericReportXlsx,
  buildIndividualFormXlsx,
};
