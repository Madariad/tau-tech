'use strict';

const express = require('express');
const { authMiddleware } = require('../auth');
const { loadVariantBase, getVariantControls } = require('../variantContext');

const router = express.Router();

router.get('/variants/:id/controls', authMiddleware, (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const base = loadVariantBase(id);
    if (req.user.role === 'observer' && base.variant.status !== 'approved') {
      return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Доступ только к утверждённым вариантам' } });
    }
    const ctrl = getVariantControls(id);
    res.json(ctrl);
  } catch (err) {
    next(err);
  }
});

module.exports = router;
