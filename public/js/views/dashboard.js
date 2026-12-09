import { api } from '../api.js';
import { t, tCode, statusLabel } from '../i18n.js';
import { h, fmtHours, stamp, loadRuler, svgCheck } from '../ui.js';

const WORKFLOW_ORDER = ['imported', 'draft', 'conflicts', 'submitted', 'returned', 'agreed', 'approved', 'archived'];

export async function renderDashboard(ctx) {
  const variant = ctx.variant;
  if (!variant) {
    return h(
      'div',
      null,
      h('div', { class: 'page-head' }, h('h1', null, t('nav.dashboard'))),
      h('div', { class: 'sheet-panel' }, 'Нет вариантов распределения для выбранного учебного года. Перейдите в раздел «Импорт».')
    );
  }

  const [vRes, ctrlRes, tRes] = await Promise.all([
    api.get(`/api/variants/${variant.id}`),
    ctx.state.user.role === 'observer' ? Promise.resolve({ items: [], counts: { error: 0, warning: 0 }, equality: variant }) : api.get(`/api/variants/${variant.id}/controls`),
    api.get(`/api/variants/${variant.id}/teachers-load`),
  ]);

  const v = vRes.variant;
  const eq = vRes.controls.equality;
  const counts = vRes.controls.counts;
  const teachersLoad = tRes.teachers_load || [];
  const items = ctrlRes.items || [];

  const canAllocate = ['admin', 'head', 'planner'].includes(ctx.state.user.role) &&
    ['draft', 'imported', 'conflicts', 'returned'].includes(v.status) &&
    v.kind === 'working';

  const head = h(
    'div',
    { class: 'page-head' },
    h(
      'div',
      null,
      h('div', { class: 'small-caps' }, `${/^вариант/i.test(v.name || '') ? v.name : `Вариант ${v.name}`} · v${v.version}`),
      h('h1', null, t('nav.dashboard'))
    ),
    h(
      'div',
      { class: 'page-actions' },
      stamp(v.status),
      canAllocate
        ? h(
            'button',
            {
              class: 'btn btn-primary',
              onclick: () => { location.hash = '#/allocation'; },
            },
            'Перейти к распределению'
          )
        : null
    )
  );

  // Signature Control Equality Equation
  const eqBox = h(
    'div',
    { class: 'equation-box' },
    h(
      'div',
      { class: 'equation-terms' },
      h(
        'div',
        { class: 'eq-term' },
        h('span', { class: 'eq-num' }, fmtHours(eq.source)),
        h('span', { class: 'small-caps' }, t('eq.source'))
      ),
      h('span', { class: 'eq-op' }, '='),
      h(
        'div',
        { class: 'eq-term' },
        h('span', { class: 'eq-num text-ok' }, fmtHours(eq.assigned)),
        h('span', { class: 'small-caps' }, `${t('eq.assigned')} (${v.pctAssigned}%)`)
      ),
      h('span', { class: 'eq-op' }, '+'),
      h(
        'div',
        { class: 'eq-term' },
        h('span', { class: `eq-num ${eq.unassigned > 0 ? 'text-accent' : ''}` }, fmtHours(eq.unassigned)),
        h('span', { class: 'small-caps' }, t('eq.unassigned'))
      ),
      h(
        'div',
        { class: 'eq-check', title: eq.ok ? t('eq.ok') : t('eq.broken') },
        svgCheck(eq.ok),
        h('span', { class: 'small-caps', style: { color: eq.ok ? 'var(--ok)' : 'var(--accent)' } }, eq.ok ? t('eq.ok') : t('eq.broken'))
      )
    ),
    h(
      'div',
      { style: { textAlign: 'right' } },
      h('div', { class: 'mono', style: { fontSize: '18px', fontWeight: 700 } }, `${counts.error} ош. · ${counts.warning} пред.`),
      h('div', { class: 'small-caps' }, `Штат ППС: ${teachersLoad.length} чел.`)
    )
  );

  // Workflow line
  const curIdx = WORKFLOW_ORDER.indexOf(v.status);
  const wfPanel = h(
    'div',
    { class: 'sheet-panel', style: { padding: '12px 18px' } },
    h(
      'div',
      { class: 'workflow-line' },
      WORKFLOW_ORDER.flatMap((st, idx) => {
        const cls = idx < curIdx ? 'past' : idx === curIdx ? 'current' : '';
        const node = h('span', { class: `wf-step ${cls}` }, statusLabel(st));
        return idx < WORKFLOW_ORDER.length - 1 ? [node, h('span', { class: 'wf-line' })] : [node];
      })
    )
  );

  // Left: Teachers at a glance with load rulers
  const teachersPanel = h(
    'div',
    { class: 'sheet-panel' },
    h(
      'div',
      { class: 'sheet-panel-title' },
      h('span', null, 'Загрузка ППС по нормативу'),
      h('a', { href: '#/reports?id=summary', class: 'small-caps' }, 'Полный отчёт →')
    ),
    h(
      'div',
      { style: { maxHeight: '420px', overflowY: 'auto' } },
      h(
        'table',
        { class: 'ledger-table' },
        h('thead', null, h('tr', null, h('th', null, 'Преподаватель'), h('th', { class: 'num' }, 'Ставка'), h('th', null, 'Шкала нагрузки (I сем. ■ / II сем. ▨)'))),
        h(
          'tbody',
          null,
          teachersLoad.map((tl) =>
            h(
              'tr',
              null,
              h(
                'td',
                null,
                h('div', { style: { fontWeight: 600 } }, tl.full_name),
                h('div', { class: 'small-caps' }, tl.position)
              ),
              h('td', { class: 'num' }, (tl.is_head ? 0.4 : tl.rate) + (tl.extra_rate || 0)),
              h('td', { style: { minWidth: '210px' } }, loadRuler({ sem1: tl.sem1, sem2: tl.sem2, min: tl.min, norm: tl.norm, max: tl.max }))
            )
          )
        )
      )
    )
  );

  // Right: Requires attention (top controls)
  const topItems = [...items].sort((a, b) => (a.severity === 'error' ? -1 : 1) - (b.severity === 'error' ? -1 : 1)).slice(0, 14);
  const attentionPanel = h(
    'div',
    { class: 'sheet-panel' },
    h(
      'div',
      { class: 'sheet-panel-title' },
      h('span', null, 'Требует внимания'),
      ctx.state.user.role !== 'observer' ? h('a', { href: '#/controls', class: 'small-caps' }, `Все (${items.length}) →`) : null
    ),
    topItems.length === 0
      ? h('div', { class: 'text-ok' }, 'Критических замечаний и конфликтов не выявлено.')
      : h(
          'table',
          { class: 'ledger-table' },
          h(
            'tbody',
            null,
            topItems.map((it) =>
              h(
                'tr',
                null,
                h(
                  'td',
                  { style: { width: '90px' } },
                  h('span', { class: `marker ${it.severity === 'error' ? 'marker-err' : 'marker-warn'}` }, it.severity === 'error' ? 'ОШИБКА' : 'ПРЕДУПР.')
                ),
                h('td', null, tCode(it.code, it.params))
              )
            )
          )
        )
  );

  return h('div', null, head, eqBox, wfPanel, h('div', { class: 'two-col' }, teachersPanel, attentionPanel));
}
