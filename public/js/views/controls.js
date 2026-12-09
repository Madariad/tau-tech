import { api } from '../api.js';
import { t, tCode } from '../i18n.js';
import { h, fmtHours, renderTable, svgCheck } from '../ui.js';

export async function renderControls(ctx) {
  const variant = ctx.variant;
  if (!variant) {
    return h('div', null, h('div', { class: 'page-head' }, h('h1', null, t('nav.controls'))), h('div', { class: 'sheet-panel' }, 'Нет активного варианта.'));
  }

  const res = await api.get(`/api/variants/${variant.id}/controls`);
  const container = h('div', null);
  let sevFilter = 'all';
  let codeFilter = 'all';

  const codes = [...new Set((res.items || []).map((i) => i.code))];

  function draw() {
    container.innerHTML = '';
    let rows = res.items || [];
    if (sevFilter !== 'all') rows = rows.filter((i) => i.severity === sevFilter);
    if (codeFilter !== 'all') rows = rows.filter((i) => i.code === codeFilter);

    const eq = res.equality;
    const head = h(
      'div',
      { class: 'page-head' },
      h('div', null, h('div', { class: 'small-caps' }, `${variant.name} · v${variant.version}`), h('h1', null, t('nav.controls'))),
      h(
        'div',
        { class: 'page-actions' },
        h('span', { class: 'marker marker-err' }, `Ошибок: ${res.counts.error}`),
        h('span', { class: 'marker marker-warn' }, `Предупреждений: ${res.counts.warning}`),
        h('span', { class: `marker ${res.blocking ? 'marker-err' : 'marker-ok'}` }, `Блокирующих: ${res.counts.blocking}`)
      )
    );

    const eqPanel = h(
      'div',
      { class: 'sheet-panel', style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' } },
      h(
        'div',
        { class: 'mono', style: { fontSize: '16px', fontWeight: 700 } },
        `${fmtHours(eq.source)} = ${fmtHours(eq.assigned)} + ${fmtHours(eq.unassigned)}`
      ),
      h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px' } }, svgCheck(eq.ok), h('span', null, eq.ok ? t('eq.ok') : t('eq.broken')))
    );

    const filters = h(
      'div',
      { class: 'filters-bar' },
      h(
        'select',
        { class: 'input', value: sevFilter, onchange: (e) => { sevFilter = e.target.value; draw(); } },
        h('option', { value: 'all', selected: sevFilter === 'all' }, 'Все уровни'),
        h('option', { value: 'error', selected: sevFilter === 'error' }, 'Только ошибки'),
        h('option', { value: 'warning', selected: sevFilter === 'warning' }, 'Только предупреждения')
      ),
      h(
        'select',
        { class: 'input', value: codeFilter, onchange: (e) => { codeFilter = e.target.value; draw(); } },
        h('option', { value: 'all', selected: codeFilter === 'all' }, 'Все типы проверок'),
        codes.map((c) => h('option', { value: c, selected: codeFilter === c }, c))
      ),
      h('span', { class: 'small-caps' }, `Показано: ${rows.length}`)
    );

    const table = renderTable({
      columns: [
        {
          key: 'severity',
          label: 'Уровень',
          render: (r) => h('span', { class: `marker ${r.severity === 'error' ? 'marker-err' : 'marker-warn'}` }, r.severity === 'error' ? 'ОШИБКА' : 'ПРЕДУПР.'),
        },
        { key: 'code', label: 'Код', render: (r) => h('span', { class: 'mono' }, r.code) },
        { key: 'msg', label: 'Описание нарушения', render: (r) => tCode(r.code, r.params) },
        {
          key: 'link',
          label: 'Переход',
          render: (r) => {
            if (r.refs?.unit_key) {
              return h('a', { href: `#/allocation?unit=${encodeURIComponent(r.refs.unit_key)}` }, 'Открыть в распределении →');
            }
            if (r.refs?.teacher_id) {
              return h('a', { href: `#/teachers/${r.refs.teacher_id}` }, 'Открыть карточку ППС →');
            }
            return '—';
          },
        },
      ],
      rows,
      emptyText: 'Нарушений по выбранным фильтрам не найдено.',
    });

    container.appendChild(head);
    container.appendChild(eqPanel);
    container.appendChild(filters);
    container.appendChild(table);
  }

  draw();
  return container;
}
