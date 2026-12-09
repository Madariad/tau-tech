'use strict';

const HOUR_FIELDS = [
  'h_lecture',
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

function round2(n) {
  return Math.round((Number(n || 0) + Number.EPSILON) * 100) / 100;
}

function unwrapValue(v) {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'object') {
    if (v.error) return null;
    if ('result' in v) return unwrapValue(v.result);
    if (Array.isArray(v.richText)) {
      return v.richText.map((part) => (part && part.text ? String(part.text) : '')).join('');
    }
    if (typeof v.text === 'string') return v.text;
    if (typeof v.hyperlink === 'string') return v.text || v.hyperlink;
    return null;
  }
  if (typeof v === 'string') {
    const trimmed = v.trim();
    if (trimmed === '#REF!' || trimmed === '#VALUE!' || trimmed === '#NAME?' || trimmed === '#N/A' || trimmed === '#DIV/0!') {
      return null;
    }
  }
  return v;
}

function cellValue(cell) {
  if (cell === null || cell === undefined) return null;
  // ExcelJS Cell instances expose .value and .address (and also .result on prototype!)
  if (typeof cell === 'object' && 'address' in cell && 'value' in cell) {
    return unwrapValue(cell.value);
  }
  return unwrapValue(cell);
}

function num(v) {
  const val = cellValue(v);
  if (val === null || val === undefined || val === '') return 0;
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  const s = String(val).replace(/\s+/g, '').replace(',', '.');
  const parsed = Number(s);
  return Number.isFinite(parsed) ? parsed : 0;
}

function normName(s) {
  return String(s || '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function mapKzToRu(s) {
  return s
    .replace(/қ/g, 'к')
    .replace(/ғ/g, 'г')
    .replace(/ұ/g, 'у')
    .replace(/ү/g, 'у')
    .replace(/ә/g, 'а')
    .replace(/ө/g, 'о')
    .replace(/і/g, 'и')
    .replace(/ң/g, 'н')
    .replace(/һ/g, 'х')
    .replace(/ё/g, 'е');
}

function cleanTeacherDisplay(s) {
  return String(s || '')
    .normalize('NFC')
    .replace(/\(возложение[^)]*\)?/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function nameKey(s) {
  let str = String(s || '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/\([^)]*\)?/g, '')
    .replace(/^у\s+(?=вакансия)/, '');
  str = mapKzToRu(str);
  return str
    .replace(/,/g, '.')
    .replace(/[.\s]+/g, '')
    .trim();
}

function surnameKey(s) {
  let str = String(s || '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/\([^)]*\)?/g, '')
    .replace(/^у\s+(?=вакансия)/, '')
    .trim();
  const firstWord = str.split(/[\s.,]+/)[0] || '';
  return mapKzToRu(firstWord).trim();
}

function normGroup(s) {
  return String(s || '')
    .normalize('NFC')
    .replace(/\s+/g, ' ')
    .replace(/\s*-\s*/g, '-')
    .replace(/\s*\(\s*/g, ' (')
    .replace(/\s*\)/g, ')')
    .toUpperCase()
    .trim();
}

function programFromGroup(groupCode) {
  const g = normGroup(groupCode);
  if (!g) return '';
  // Strip trailing year/branch numbers like -22-1, -24-2(Зима)
  const parts = g.split(',').map((p) => p.trim()).filter(Boolean);
  const progs = new Set();
  for (let p of parts) {
    p = p.replace(/\([^)]*\)/g, '').trim();
    p = p.replace(/-\d+(-\d+)?$/, '').trim();
    p = p.replace(/^(УС|УВ|МН|МП|Д)-/, '').trim();
    p = p.replace(/^МН-|^МП-/, '').trim();
    if (p) progs.add(p);
  }
  return [...progs].join(', ');
}

function langFromGroup(groupCode) {
  const g = normGroup(groupCode);
  if (!g) return null;
  const cleaned = g.replace(/\([^)]*\)/g, '').trim();
  const m = cleaned.match(/-(\d+)\s*$/);
  if (!m) return null;
  const digit = Number(m[1]);
  if (!Number.isFinite(digit)) return null;
  return digit % 2 === 1 ? 'KZ' : 'RU';
}

module.exports = {
  HOUR_FIELDS,
  round2,
  cellValue,
  num,
  normName,
  mapKzToRu,
  cleanTeacherDisplay,
  nameKey,
  surnameKey,
  normGroup,
  programFromGroup,
  langFromGroup,
};
