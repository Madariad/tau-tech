'use strict';

const BASE = process.env.BASE_URL || 'http://127.0.0.1:3000';

const ACCOUNTS = [
  { login: 'zav', password: 'zav123', role: 'head' },
  { login: 'otv', password: 'otv123', role: 'planner' },
  { login: 'dekanat', password: 'dek123', role: 'dean' },
  { login: 'admin', password: 'admin123', role: 'admin' },
  { login: 'tokesheva', password: 'teach123', role: 'teacher' },
  { login: 'observer', password: 'obs123', role: 'observer' },
];

const LEAK_RE = /^(applied|pending|rejected|undone|assign|unassign|allocate|transition|draft|submitted|agreed|approved|returned)$/;

function checkLeak(val, where, failures) {
  if (typeof val !== 'string') return;
  const trimmed = val.trim();
  if (LEAK_RE.test(trimmed) || trimmed.startsWith('{"')) {
    failures.push(`LEAK at ${where}: ${trimmed.slice(0, 120)}`);
  }
}

function scanReportPayload(id, data, wherePrefix, failures) {
  for (let i = 0; i < (data.rows || []).length; i++) {
    const row = data.rows[i];
    for (const [k, v] of Object.entries(row)) {
      checkLeak(v, `${wherePrefix} ${id}.rows[${i}].${k}`, failures);
    }
  }
  if (data.totals && typeof data.totals === 'object') {
    for (const [k, v] of Object.entries(data.totals)) {
      checkLeak(v, `${wherePrefix} ${id}.totals.${k}`, failures);
    }
  }
}

function extractSid(res) {
  const setCookies = typeof res.headers.getSetCookie === 'function'
    ? res.headers.getSetCookie()
    : [res.headers.get('set-cookie')].filter(Boolean);
  for (const sc of setCookies) {
    const m = /sid=[^;]+/.exec(sc);
    if (m) return m[0];
  }
  return '';
}

async function main() {
  let totalReq = 0;
  let count200 = 0;
  let countExpected403 = 0;
  const failures = [];

  async function req(method, path, { cookie = '', body = null, expected = [200], parse = 'json', label = '' } = {}) {
    totalReq++;
    const headers = {};
    if (cookie) headers.Cookie = cookie;
    if (body !== null) headers['Content-Type'] = 'application/json';
    let res;
    try {
      res = await fetch(`${BASE}${path}`, {
        method,
        headers,
        body: body !== null ? JSON.stringify(body) : undefined,
      });
    } catch (err) {
      failures.push(`[${label}] ${method} ${path} -> FETCH_ERR: ${err.message}`);
      return { res: null, data: null };
    }

    if (res.status >= 500) {
      const txt = await res.text();
      failures.push(`[${label}] ${method} ${path} -> ${res.status}: ${txt.slice(0, 200)}`);
      return { res, data: null };
    }
    if (!expected.includes(res.status)) {
      const txt = await res.text();
      failures.push(`[${label}] ${method} ${path} -> HTTP ${res.status} (expected ${expected.join('/')}) ${txt.slice(0, 160)}`);
      return { res, data: null };
    }
    if (res.status === 403) countExpected403++;
    else if (res.status >= 200 && res.status < 300) count200++;

    if (parse === 'json') {
      const data = await res.json().catch(() => null);
      return { res, data };
    }
    if (parse === 'buf') {
      const buf = Buffer.from(await res.arrayBuffer());
      if (res.status === 200 && buf.length < 100) {
        failures.push(`[${label}] ${method} ${path} -> empty binary (${buf.length} bytes)`);
      }
      return { res, data: buf };
    }
    return { res, data: null };
  }

  for (const acc of ACCOUNTS) {
    const { res: loginRes, data: loginData } = await req('POST', '/api/login', {
      body: { login: acc.login, password: acc.password },
      label: acc.login,
    });
    const cookie = loginRes ? extractSid(loginRes) : '';
    if (!cookie || !loginData?.user) {
      failures.push(`[${acc.login}] login failed to produce sid cookie`);
      continue;
    }

    await req('GET', '/api/me', { cookie, label: acc.login });
    await req('GET', '/api/years', { cookie, label: acc.login });
    const { data: vData } = await req('GET', '/api/variants', { cookie, label: acc.login });
    const variants = vData?.variants || [];
    const v0 = variants[0] || null;

    const { data: tData } = await req('GET', '/api/teachers', { cookie, label: acc.login });
    const firstTeacherId = tData?.teachers?.[0]?.id || 1;
    await req('GET', '/api/disciplines?year=1', { cookie, label: acc.login });
    await req('GET', '/api/competence', { cookie, label: acc.login });
    await req('GET', '/api/settings', { cookie, label: acc.login });
    await req('GET', '/api/imports', { cookie, label: acc.login });

    if (v0) {
      await req('GET', `/api/variants/${v0.id}`, { cookie, label: acc.login });
      await req('GET', `/api/variants/${v0.id}/controls`, { cookie, label: acc.login });
      await req('GET', `/api/variants/${v0.id}/units`, { cookie, label: acc.login });
      await req('GET', `/api/variants/${v0.id}/teachers-load`, { cookie, label: acc.login });
      const { data: chData } = await req('GET', `/api/variants/${v0.id}/changes`, { cookie, label: acc.login });
      for (let i = 0; i < (chData?.changes || []).length; i++) {
        checkLeak(chData.changes[i].unit_label, `[${acc.login}] changes[${i}].unit_label`, failures);
      }
      await req('GET', `/api/variants/${v0.id}/remarks`, { cookie, label: acc.login });
    }

    const { data: repList } = await req('GET', '/api/reports', { cookie, label: acc.login });
    for (const rep of repList?.reports || []) {
      const qs = new URLSearchParams();
      const params = rep.params || [];
      if (params.includes('variant')) {
        if (v0) qs.set('variant', String(v0.id));
        else qs.set('variant', '2');
      }
      if (params.includes('teacher')) qs.set('teacher', String(firstTeacherId));
      if (params.includes('compare')) qs.set('compare', '1');
      const repExpected = !v0 && acc.role === 'observer' ? [403] : [200];

      const { data: repData, res: repRes } = await req('GET', `/api/reports/${rep.id}?${qs}`, {
        cookie,
        expected: repExpected,
        label: acc.login,
      });
      if (repRes?.status === 200 && repData && (rep.id === 'changes' || rep.id === 'protocol')) {
        scanReportPayload(rep.id, repData, `[${acc.login}] report`, failures);
      }

      await req('GET', `/api/reports/${rep.id}/xlsx?${qs}`, {
        cookie,
        expected: repExpected,
        parse: 'buf',
        label: acc.login,
      });
    }

    const auditExp = ['admin', 'head'].includes(acc.role) ? [200] : [403];
    await req('GET', '/api/audit?limit=50', { cookie, expected: auditExp, label: acc.login });

    const adminExp = acc.role === 'admin' ? [200] : [403];
    await req('GET', '/api/users', { cookie, expected: adminExp, label: acc.login });
    await req('GET', '/api/admin/backups', { cookie, expected: adminExp, label: acc.login });

    await req('POST', '/api/logout', { cookie, label: acc.login });
  }

  console.log(`SWEEP SUMMARY: requests=${totalReq}, ok2xx=${count200}, expected403=${countExpected403}, failures=${failures.length}`);
  if (failures.length > 0) {
    for (const f of failures) console.error('  -', f);
    console.log(`FAIL ${failures.length}`);
    process.exit(1);
  }
  console.log('OK');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
