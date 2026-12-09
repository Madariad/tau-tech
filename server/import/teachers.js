'use strict';

const { cellValue, cleanTeacherDisplay, nameKey, langFromGroup } = require('./xlsxUtil');

function mapPosition(rawPos) {
  const s = String(rawPos || '').normalize('NFC').toLowerCase().trim();
  if (!s || s === '-') return { position: 'Преподаватель', needsReview: true };
  if (s.includes('профессор') && s.includes('ассоц')) return { position: 'Ассоциированный профессор', needsReview: false };
  if (s.includes('профессор')) return { position: 'Профессор', needsReview: false };
  if (s.includes('доцент')) return { position: 'Доцент', needsReview: false };
  if (s.includes('аға оқытушы') || s.includes('старший преподаватель')) return { position: 'Старший преподаватель', needsReview: false };
  if (s.includes('оқытушы') || s.includes('преподаватель')) return { position: 'Преподаватель', needsReview: false };
  return { position: rawPos.trim(), needsReview: false };
}

function cleanDegreeOrTitle(raw) {
  const s = String(raw || '').replace(/^(Ғылыми дәрежесі|Ғылыми атағы|Ученая степень|Ученое звание)\s*:\s*/i, '').trim();
  if (!s || s === '-' || s === '—') return '';
  return s;
}

function parseIndividualSheet(ws) {
  const byKey = new Map();
  let current = null;

  for (let r = 1; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const bVal = cellValue(row.getCell(2));
    const bStr = bVal !== null && bVal !== undefined ? String(bVal).trim() : '';

    if (/^Оқытушы\s*:/i.test(bStr) || /^Преподаватель\s*:/i.test(bStr)) {
      const rawName = bStr.replace(/^(Оқытушы|Преподаватель)\s*:\s*/i, '').trim();
      const key = nameKey(rawName);
      if (!key || key.includes('вакансия')) {
        current = null;
        continue;
      }

      const isExtra = /\(возложение/i.test(rawName);
      const displayName = cleanTeacherDisplay(rawName);

      const fVal = String(cellValue(row.getCell(6)) ?? '');
      const mVal = String(cellValue(row.getCell(13)) ?? '');
      const sVal = String(cellValue(row.getCell(19)) ?? '');
      const rawPos = sVal.replace(/^(Лауазымы|Должность)\s*:\s*/i, '').trim();
      const { position, needsReview } = mapPosition(rawPos);
      const degree = cleanDegreeOrTitle(fVal);
      const title = cleanDegreeOrTitle(mVal);

      if (!byKey.has(key)) {
        const rec = {
          full_name: displayName,
          name_key: key,
          position,
          degree,
          title,
          staff_status: needsReview ? 'совместитель' : 'штатный',
          rate: needsReview ? 0.5 : 1.0,
          extra_rate: isExtra ? 0.5 : 0,
          is_head: 0,
          languages: new Set(),
          levels: new Set(['bachelor']),
          needs_review: needsReview ? 1 : 0,
        };
        byKey.set(key, rec);
        current = rec;
      } else {
        const rec = byKey.get(key);
        if (isExtra) {
          rec.extra_rate = 0.5;
        }
        // Upgrade position if a later/earlier block had a concrete position
        if (rec.needs_review && !needsReview) {
          rec.position = position;
          rec.staff_status = 'штатный';
          rec.rate = 1.0;
          rec.needs_review = 0;
        }
        if (!rec.degree && degree) rec.degree = degree;
        if (!rec.title && title) rec.title = title;
        current = rec;
      }
      continue;
    }

    if (current) {
      // Collect languages & levels observed on individual rows
      const eVal = String(cellValue(row.getCell(5)) ?? '').trim();
      const fVal = String(cellValue(row.getCell(6)) ?? '').trim().toUpperCase();
      const bLower = bStr.toLowerCase();
      if (['KZ', 'RU', 'EN'].includes(fVal)) {
        current.languages.add(fVal);
      } else if (eVal) {
        const gl = langFromGroup(eVal);
        if (gl) current.languages.add(gl);
      }
      if (bLower.includes('ағылшын') || bLower.includes('английск')) {
        current.languages.add('EN');
      }
      if (/^(МН|МП)-/i.test(eVal)) current.levels.add('master');
      if (/^Д-/i.test(eVal)) current.levels.add('doctoral');
    }
  }

  return [...byKey.values()].map((t) => ({
    ...t,
    languages: t.languages.size > 0 ? [...t.languages] : ['RU'],
    levels: [...t.levels],
  }));
}

module.exports = {
  parseIndividualSheet,
};
