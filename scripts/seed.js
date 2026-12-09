'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const ExcelJS = require('exceljs');
const { DEFAULT_DB_PATH, openDb, closeDb, q, nowIso } = require('../server/db');
const { ensureDefaultSettings } = require('../server/settings');
const { hashPassword } = require('../server/auth');
const { nameKey } = require('../server/import/xlsxUtil');
const {
  pickSheet,
  parseWorksheetForMode,
  commitTeachersData,
  commitLoadData,
  commitEtalonData,
} = require('../server/import/service');
const { runAndPersistAllocation } = require('../server/variantContext');

const SAMPLE_PATH = path.join(__dirname, '..', 'data', 'samples', 'Нагрузка_2025-2026.xlsx');

async function seed() {
  const args = new Set(process.argv.slice(2));
  const dbPath = process.env.DB_PATH || DEFAULT_DB_PATH;

  if (args.has('--reset')) {
    closeDb();
    for (const suffix of ['', '-wal', '-shm']) {
      const f = dbPath + suffix;
      if (fs.existsSync(f)) fs.unlinkSync(f);
    }
  }

  openDb(dbPath);
  ensureDefaultSettings();

  if (args.has('--if-empty')) {
    const cnt = q('SELECT COUNT(*) AS c FROM users').get().c;
    if (cnt > 0) {
      console.log('База данных уже инициализирована (--if-empty: пропуск).');
      closeDb();
      return;
    }
  }

  // Year 2025-2026
  let year = q("SELECT * FROM years WHERE title = '2025-2026'").get();
  if (!year) {
    const yInfo = q("INSERT INTO years(title) VALUES ('2025-2026')").run();
    year = q('SELECT * FROM years WHERE id = ?', [Number(yInfo.lastInsertRowid)]).get();
  }

  // Load workbook ONCE to save memory
  const buf = fs.readFileSync(SAMPLE_PATH);
  const sha = crypto.createHash('sha1').update(buf).digest('hex');
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf);

  // 1. Teachers from Инд.нагрузка
  const indWs = pickSheet(wb, 'teachers');
  const parsedTeachers = parseWorksheetForMode(indWs, 'teachers');
  commitTeachersData(parsedTeachers.teachers, {
    yearId: year.id,
    filename: path.basename(SAMPLE_PATH),
    sha,
    sheet: indWs.name,
    userId: null,
    protocol: [],
  });

  // Create demo users (after teachers so tokesheva links to her teacher_id)
  const tokKey = nameKey('Токешева К.Н.');
  const tokTeacher = q('SELECT id FROM teachers WHERE name_key = ?', [tokKey]).get();

  const demoUsers = [
    { login: 'admin', pass: 'admin123', name: 'Администратор ИС', role: 'admin', teacher_id: null },
    { login: 'zav', pass: 'zav123', name: 'Заведующий кафедрой', role: 'head', teacher_id: null },
    { login: 'otv', pass: 'otv123', name: 'Ответственный по кафедре', role: 'planner', teacher_id: null },
    { login: 'dekanat', pass: 'dek123', name: 'Деканат факультета', role: 'dean', teacher_id: null },
    { login: 'observer', pass: 'obs123', name: 'Наблюдатель УМО', role: 'observer', teacher_id: null },
    { login: 'tokesheva', pass: 'teach123', name: 'Токешева К.Н.', role: 'teacher', teacher_id: tokTeacher ? tokTeacher.id : null },
  ];

  for (const u of demoUsers) {
    q(
      `INSERT INTO users(login, name, role, pass_hash, teacher_id, lang)
       VALUES (?, ?, ?, ?, ?, 'ru')
       ON CONFLICT(login) DO UPDATE SET name=excluded.name, role=excluded.role, teacher_id=excluded.teacher_id`,
      [u.login, u.name, u.role, hashPassword(u.pass), u.teacher_id]
    ).run();
  }
  const zavUser = q("SELECT id FROM users WHERE login = 'zav'").get();
  const userId = zavUser ? zavUser.id : null;

  // 2. Load from Общ.нагруз.25-26
  const loadWs = pickSheet(wb, 'load');
  const parsedLoad = parseWorksheetForMode(loadWs, 'load');
  const loadCommit = commitLoadData(parsedLoad, {
    yearId: year.id,
    filename: path.basename(SAMPLE_PATH),
    sha,
    sheet: loadWs.name,
    userId,
  });

  // 3. Etalon from Общ.нагр.25-26 c ФИО
  const etalonWs = pickSheet(wb, 'etalon');
  const parsedEtalon = parseWorksheetForMode(etalonWs, 'etalon');
  const etalonCommit = commitEtalonData(parsedEtalon, {
    yearId: year.id,
    filename: path.basename(SAMPLE_PATH),
    sha,
    sheet: etalonWs.name,
    userId,
  });

  // 4. Working variant "Вариант А" & run automatic allocation
  let varA = q("SELECT * FROM variants WHERE year_id = ? AND name = 'Вариант А' AND kind = 'working'", [year.id]).get();
  if (!varA) {
    const vInfo = q(
      `INSERT INTO variants(year_id, name, status, kind, created_by, created_at, version)
       VALUES (?, 'Вариант А', 'imported', 'working', ?, ?, 1)`,
      [year.id, userId, nowIso()]
    ).run();
    varA = q('SELECT * FROM variants WHERE id = ?', [Number(vInfo.lastInsertRowid)]).get();
  }

  const allocRes = runAndPersistAllocation({
    variantId: varA.id,
    onlyUnlocked: true,
    userId,
  });

  // Print summary
  const teacherCount = q('SELECT COUNT(*) AS c FROM teachers WHERE active = 1').get().c;
  const levelStats = q(
    `SELECT level, COUNT(*) AS cnt, ROUND(SUM(h_total), 2) AS hours
     FROM load_rows WHERE year_id = ? GROUP BY level`,
    [year.id]
  ).all();

  console.log('=== АИС «Академическая нагрузка»: Итоги инициализации ===');
  console.log(`Преподавателей (ППС): ${teacherCount}`);
  console.log(`Импорт нагрузки: вставлено ${loadCommit.inserted} строк, дубликатов ${loadCommit.duplicates}, пропущено ${loadCommit.skipped}`);
  for (const ls of levelStats) {
    console.log(`  Уровень ${ls.level}: ${ls.cnt} строк, ${ls.hours} ч`);
  }
  console.log(`Эталон: сопоставлено ${etalonCommit.matched}, не сопоставлено ${etalonCommit.unmatched}, записей компетенций ${etalonCommit.competenceCount}`);
  console.log(`Вариант А (id=${varA.id}, статус=${allocRes.status}):`);
  console.log(`  Единиц нагрузки: ${allocRes.protocol.units}, распределено: ${allocRes.protocol.assignedUnits}, не распределено: ${allocRes.protocol.unassignedUnits}`);
  console.log(`  Часы: ${allocRes.protocol.hoursAssigned} / ${allocRes.protocol.hoursTotal} (${allocRes.protocol.pctAssigned}%)`);
  console.log(`  Контрольное равенство: ${allocRes.controls.equality.source} = ${allocRes.controls.equality.assigned} + ${allocRes.controls.equality.unassigned} (ok=${allocRes.controls.equality.ok})`);
  console.log(`  Контроль ошибок: errors=${allocRes.controls.counts.error}, warnings=${allocRes.controls.counts.warning}, blocking=${allocRes.controls.counts.blocking}`);

  const subtotalWarns = (parsedLoad.warnings || []).filter((w) => w.code === 'SHEET_SUBTOTAL_MISMATCH');
  if (subtotalWarns.length > 0) {
    console.log('  Предупреждения протокола импорта:');
    for (const w of subtotalWarns) console.log(`    - [${w.code}] ${w.message}`);
  }

  closeDb();
}

seed().catch((err) => {
  console.error('Ошибка seed:', err);
  process.exit(1);
});
