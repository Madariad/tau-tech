'use strict';

const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { createApp } = require('../server/index');
const { closeDb } = require('../server/db');

async function main() {
  const app = createApp();
  const server = await new Promise((resolve, reject) => {
    const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
    srv.on('error', reject);
  });

  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  let cookie = '';
  let failed = 0;

  async function req(method, urlPath, body = null, headers = {}) {
    const h = { ...headers };
    if (cookie) h.cookie = cookie;
    let payload = body;
    if (body !== null && !Buffer.isBuffer(body) && typeof body === 'object') {
      h['content-type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    const res = await fetch(`${baseUrl}${urlPath}`, { method, headers: h, body: payload });
    const sc = res.headers.get('set-cookie');
    if (sc) {
      const m = sc.match(/sid=[^;]+/);
      if (m) cookie = m[0];
    }
    return res;
  }

  async function step(name, fn) {
    try {
      await fn();
      console.log(`PASS: ${name}`);
    } catch (err) {
      failed++;
      console.error(`FAIL: ${name} -> ${err.message}`);
    }
  }

  try {
    let variantId = null;
    let firstTeacherId = null;
    let previewToken = null;
    let targetUnit = null;
    let targetCandId = null;

    await step('1. Login as zav/zav123', async () => {
      const res = await req('POST', '/api/login', { login: 'zav', password: 'zav123' });
      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal(data.user.role, 'head');
    });

    await step('2. GET /api/variants?year=1 finds working variant', async () => {
      const res = await req('GET', '/api/variants?year=1');
      assert.equal(res.status, 200);
      const data = await res.json();
      const working = (data.variants || []).find((v) => v.kind === 'working');
      assert.ok(working, 'working variant exists');
      variantId = working.id;
    });

    await step('3. GET /api/variants/:id/controls equality.ok === true', async () => {
      const res = await req('GET', `/api/variants/${variantId}/controls`);
      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal(data.equality.ok, true);
    });

    await step('4. GET /api/reports/summary?variant=:id has rows', async () => {
      const res = await req('GET', `/api/reports/summary?variant=${variantId}`);
      assert.equal(res.status, 200);
      const data = await res.json();
      assert.ok(Array.isArray(data.rows) && data.rows.length > 0);
      const tRes = await req('GET', '/api/teachers');
      const tData = await tRes.json();
      firstTeacherId = tData.teachers[0].id;
    });

    await step('5. GET /api/reports/summary/xlsx > 5000 bytes', async () => {
      const res = await req('GET', `/api/reports/summary/xlsx?variant=${variantId}`);
      assert.equal(res.status, 200);
      const buf = await res.arrayBuffer();
      assert.ok(buf.byteLength > 5000, `Expected >5000 bytes, got ${buf.byteLength}`);
    });

    await step('6. GET /api/reports/individual/xlsx > 5000 bytes', async () => {
      const res = await req('GET', `/api/reports/individual/xlsx?variant=${variantId}&teacher=${firstTeacherId}`);
      assert.equal(res.status, 200);
      const buf = await res.arrayBuffer();
      assert.ok(buf.byteLength > 5000, `Expected >5000 bytes, got ${buf.byteLength}`);
    });

    await step('7. POST /api/import/preview detects all rows as duplicates', async () => {
      const buf = fs.readFileSync(path.join(__dirname, '..', 'data', 'samples', 'Нагрузка_2025-2026.xlsx'));
      const res = await req(
        'POST',
        '/api/import/preview?filename=t.xlsx&mode=load&year=1',
        buf,
        { 'content-type': 'application/octet-stream' }
      );
      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal(data.counts.duplicatesInDb, data.counts.total);
      previewToken = data.token;
    });

    await step('8. POST /api/import/commit inserts 0 rows on re-import', async () => {
      const res = await req('POST', '/api/import/commit', { token: previewToken, year_id: 1 });
      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal(data.inserted, 0);
    });

    await step('9. GET / returns <div id="app">', async () => {
      const res = await req('GET', '/');
      assert.equal(res.status, 200);
      const html = await res.text();
      assert.ok(html.includes('<div id="app">'));
    });

    await step('10. Login as otv and propose change -> pending === true', async () => {
      const lRes = await req('POST', '/api/login', { login: 'otv', password: 'otv123' });
      assert.equal(lRes.status, 200);

      const uRes = await req('GET', `/api/variants/${variantId}/units`);
      const uData = await uRes.json();
      // Find an assigned unit that has another feasible candidate
      for (const u of uData.units) {
        if (!u.teacher_id) continue;
        const cRes = await req('GET', `/api/variants/${variantId}/units/${encodeURIComponent(u.unit_key)}/candidates`);
        const cData = await cRes.json();
        const alt = (cData.candidates || []).find((c) => c.ok && !c.is_current);
        if (alt) {
          targetUnit = u;
          targetCandId = alt.teacher_id;
          break;
        }
      }
      assert.ok(targetUnit && targetCandId, 'Found assigned unit with alternative feasible candidate');

      const aRes = await req('POST', `/api/variants/${variantId}/assign`, {
        unit_key: targetUnit.unit_key,
        teacher_id: targetCandId,
        comment: 'Тестовая корректировка ответственным',
        expected_updated_at: targetUnit.updated_at,
      });
      assert.equal(aRes.status, 200);
      const aData = await aRes.json();
      assert.equal(aData.pending, true);
    });

    await step('11. Login as zav and verify pending change exists', async () => {
      const lRes = await req('POST', '/api/login', { login: 'zav', password: 'zav123' });
      assert.equal(lRes.status, 200);
      const chRes = await req('GET', `/api/variants/${variantId}/changes`);
      assert.equal(chRes.status, 200);
      const chData = await chRes.json();
      const pending = (chData.changes || []).filter((c) => c.state === 'pending');
      assert.equal(pending.length, 1);
    });
  } finally {
    await new Promise((resolve) => server.close(resolve));
    closeDb();
  }

  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
