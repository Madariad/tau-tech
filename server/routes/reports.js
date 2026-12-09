'use strict';

const express = require('express');
const { authMiddleware } = require('../auth');
const { REPORT_DEFS, REPORT_MAP } = require('../reports/registry');
const { buildGenericReportXlsx, buildIndividualFormXlsx } = require('../reports/xlsx');

const router = express.Router();

router.get('/', authMiddleware, (req, res) => {
  res.json({
    reports: REPORT_DEFS.map((r) => ({ id: r.id, titleKey: r.titleKey, params: r.params })),
  });
});

router.get('/:id', authMiddleware, (req, res, next) => {
  try {
    const def = REPORT_MAP.get(req.params.id);
    if (!def) {
      return res.status(404).json({ error: { code: 'REPORT_NOT_FOUND', message: 'Отчёт не найден' } });
    }
    const query = { ...req.query };
    if (req.user.role === 'teacher' && def.id === 'individual' && req.user.teacher_id) {
      query.teacher = req.user.teacher_id;
    }
    const data = def.build(query);
    if (req.user.role === 'observer' && data.meta?.variant?.status !== 'approved') {
      return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Наблюдатель может просматривать отчёты только по утверждённому варианту' } });
    }
    res.json({ report: { id: def.id, titleKey: def.titleKey }, ...data });
  } catch (err) {
    next(err);
  }
});

router.get('/:id/xlsx', authMiddleware, async (req, res, next) => {
  try {
    const def = REPORT_MAP.get(req.params.id);
    if (!def) {
      return res.status(404).json({ error: { code: 'REPORT_NOT_FOUND', message: 'Отчёт не найден' } });
    }
    const query = { ...req.query };
    if (req.user.role === 'teacher' && def.id === 'individual' && req.user.teacher_id) {
      query.teacher = req.user.teacher_id;
    }
    const data = def.build(query);
    if (req.user.role === 'observer' && data.meta?.variant?.status !== 'approved') {
      return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Доступ только к утверждённым вариантам' } });
    }
    const buf = def.id === 'individual'
      ? await buildIndividualFormXlsx(data)
      : await buildGenericReportXlsx(def, data);

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="report_${def.id}.xlsx"`);
    res.send(buf);
  } catch (err) {
    next(err);
  }
});

module.exports = router;
