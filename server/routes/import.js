'use strict';

const express = require('express');
const ExcelJS = require('exceljs');
const { q } = require('../db');
const { authMiddleware, requireRole } = require('../auth');
const { previewImport, commitImport } = require('../import/service');
const { TEMPLATE_COLUMNS } = require('../import/template');

const router = express.Router();

router.post('/import/preview', authMiddleware, requireRole('planner', 'head', 'admin'), async (req, res, next) => {
  try {
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
      return res.status(400).json({ error: { code: 'EMPTY_FILE', message: 'Файл не передан или пуст' } });
    }
    const filename = req.query.filename ? String(req.query.filename) : 'upload.xlsx';
    const mode = req.query.mode ? String(req.query.mode) : 'load';
    const sheet = req.query.sheet ? String(req.query.sheet) : null;
    const yearId = Number(req.query.year || req.query.year_id || 1);

    let mapping = null;
    if (req.query.mapping) {
      try {
        mapping = JSON.parse(String(req.query.mapping));
      } catch (_) {
        return res.status(400).json({ error: { code: 'BAD_MAPPING', message: 'Некорректное сопоставление столбцов' } });
      }
    }

    const result = await previewImport({
      buffer: req.body,
      filename,
      mode,
      sheet,
      mapping,
      yearId,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.post('/import/commit', authMiddleware, requireRole('planner', 'head', 'admin'), (req, res, next) => {
  try {
    const { token, year_id } = req.body || {};
    if (!token) {
      return res.status(400).json({ error: { code: 'MISSING_TOKEN', message: 'Требуется токен предпросмотра' } });
    }
    const yearId = Number(year_id || 1);
    const result = commitImport({ token, yearId, userId: req.user.id });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.get('/import/template', authMiddleware, async (req, res, next) => {
  try {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Нагрузка');
    ws.addRow(TEMPLATE_COLUMNS.map((c) => c.header));
    ws.getRow(1).font = { bold: true };
    ws.addRow([
      '2025-2026', 1, '6B06101 Вычислительная техника и ПО', 'Ақпараттық технологиялар', 'CS-301',
      'Базы данных', 'бакалавриат', 3, 'RU', 'ВТПО-23-2', 24, 'очная', '', '',
      30, 0, 0, 15, 0, 14.4, 0, 3, 0, 0, 0, 0, 0, 0, 0,
    ]);
    ws.addRow([
      '2025-2026', 2, '6B06102 Информационные системы', 'Ақпараттық технологиялар', 'IS-204',
      'Программирование на Python', 'бакалавриат', 2, 'KZ', 'ИС-24-1', 30, 'очная', '', 'Пример для казахского отделения',
      30, 0, 0, 15, 0, 18, 0, 3, 0, 0, 0, 0, 0, 0, 0,
    ]);
    ws.columns.forEach((col) => { col.width = 20; });

    const ref = wb.addWorksheet('Справочник');
    ref.addRow(['Поле', 'Описание и допустимые значения']);
    ref.getRow(1).font = { bold: true };
    ref.addRow(['Семестр', '1 или 2 (обязательное поле)']);
    ref.addRow(['Наименование дисциплины', 'Полное название дисциплины (обязательное поле)']);
    ref.addRow(['Уровень обучения', 'бакалавриат, магистратура, докторантура']);
    ref.addRow(['Язык обучения', 'KZ, RU, EN']);
    ref.addRow(['Группа', 'Шифр группы (например: ИС-24-2, УВ-ИС-25-2, МН-ИС-25-2)']);
    ref.addRow(['Контингент', 'Целое число обучающихся (для практик и лаб. работ <= 36)']);
    ref.addRow(['Форма обучения', 'очная, дистанционная']);
    ref.addRow(['Числовые поля часов', 'Лекции, Практические, Студийные, Лабораторные, СРСП/Офисные, Экзамены, Пререквизиты, Письменные, Курсовые, Практика, Дипломные, Рецензирование, Магистерские, Докторские, ГЭК/АК']);
    ref.getColumn(1).width = 28;
    ref.getColumn(2).width = 75;

    const buf = await wb.xlsx.writeBuffer();
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="shablon_nagruzka.xlsx"');
    res.send(Buffer.from(buf));
  } catch (err) {
    next(err);
  }
});

router.get('/imports', authMiddleware, (req, res) => {
  const yearId = req.query.year ? Number(req.query.year) : null;
  const rows = yearId
    ? q(
        `SELECT i.*, u.name AS user_name
         FROM imports i LEFT JOIN users u ON u.id = i.user_id
         WHERE i.year_id = ? ORDER BY i.id DESC`,
        [yearId]
      ).all()
    : q(
        `SELECT i.*, u.name AS user_name
         FROM imports i LEFT JOIN users u ON u.id = i.user_id
         ORDER BY i.id DESC`
      ).all();
  res.json({
    imports: rows.map((r) => ({
      ...r,
      protocol: (() => { try { return JSON.parse(r.protocol || '[]'); } catch (_) { return []; } })(),
    })),
  });
});

module.exports = router;
