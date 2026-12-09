'use strict';

const path = require('node:path');
const express = require('express');
const { openDb } = require('./db');
const { ensureDefaultSettings } = require('./settings');

const authRoutes = require('./routes/auth');
const yearsRoutes = require('./routes/years');
const importRoutes = require('./routes/import');
const teachersRoutes = require('./routes/teachers');
const disciplinesRoutes = require('./routes/disciplines');
const competenceRoutes = require('./routes/competence');
const loadRoutes = require('./routes/load');
const variantsRoutes = require('./routes/variants');
const allocationRoutes = require('./routes/allocation');
const controlsRoutes = require('./routes/controls');
const reportsRoutes = require('./routes/reports');
const remarksRoutes = require('./routes/remarks');
const settingsRoutes = require('./routes/settings');
const usersRoutes = require('./routes/users');
const adminRoutes = require('./routes/admin');

function createApp() {
  openDb();
  ensureDefaultSettings();

  const app = express();

  app.use('/api/import/preview', express.raw({ type: 'application/octet-stream', limit: '40mb' }));
  app.use(express.json({ limit: '5mb' }));
  app.use(express.static(path.join(__dirname, '..', 'public')));

  app.use('/api', authRoutes);
  app.use('/api/years', yearsRoutes);
  app.use('/api', importRoutes);
  app.use('/api/teachers', teachersRoutes);
  app.use('/api/disciplines', disciplinesRoutes);
  app.use('/api/competence', competenceRoutes);
  app.use('/api/load', loadRoutes);
  app.use('/api/variants', variantsRoutes);
  app.use('/api', allocationRoutes);
  app.use('/api', controlsRoutes);
  app.use('/api/reports', reportsRoutes);
  app.use('/api', remarksRoutes);
  app.use('/api/settings', settingsRoutes);
  app.use('/api/users', usersRoutes);
  app.use('/api', adminRoutes);

  app.use('/api', (req, res) => {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Метод API не найден' } });
  });

  app.use((err, req, res, next) => {
    const status = err.status || 500;
    const code = err.code || 'INTERNAL_ERROR';
    const message = err.message || 'Внутренняя ошибка сервера';
    if (status >= 500) {
      console.error('[API ERROR]', err);
    }
    res.status(status).json({ error: { code, message } });
  });

  return app;
}

if (require.main === module) {
  const port = Number(process.env.PORT || 3000);
  const app = createApp();
  app.listen(port, () => {
    console.log(`АИС «Академическая нагрузка» запущена: http://localhost:${port}`);
  });
}

module.exports = { createApp };
