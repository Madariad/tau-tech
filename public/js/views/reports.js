import { api } from '../api.js';
import { t, getLang } from '../i18n.js';
import { h, renderTable, fmtHours } from '../ui.js';

export async function renderReports(ctx) {
  const variant = ctx.variant;
  if (!variant) {
    return h('div', null, h('div', { class: 'page-head' }, h('h1', null, t('nav.reports'))), h('div', { class: 'sheet-panel' }, 'Нет активного варианта.'));
  }

  const [defsRes, tRes] = await Promise.all([api.get('/api/reports'), api.get('/api/teachers')]);
  const defs = defsRes.reports || [];
  const teachers = tRes.teachers || [];

  let activeId = ctx.query.get('id') || 'summary';
  if (!defs.some((d) => d.id === activeId)) activeId = defs[0]?.id || 'summary';
  let teacherId = Number(ctx.query.get('teacher') || teachers[0]?.id || 0);
  const otherVar = ctx.state.variants.find((v) => v.id !== variant.id) || variant;
  let compareId = Number(ctx.query.get('compare') || otherVar.id);

  const container = h('div', null);

  async function draw() {
    container.innerHTML = '';
    const qs = new URLSearchParams({ variant: String(variant.id) });
    if (activeId === 'individual' && teacherId) qs.set('teacher', String(teacherId));
    if (activeId === 'compare' && compareId) qs.set('compare', String(compareId));

    const data = await api.get(`/api/reports/${encodeURIComponent(activeId)}?${qs.toString()}`);

    const head = h(
      'div',
      { class: 'page-head' },
      h('div', null, h('div', { class: 'small-caps' }, `${variant.name} · v${variant.version}`), h('h1', null, t('nav.reports'))),
      h(
        'div',
        { class: 'page-actions' },
        h('a', { class: 'btn btn-secondary', href: `/api/reports/${encodeURIComponent(activeId)}/xlsx?${qs.toString()}` }, 'Экспорт XLSX'),
        h(
          'a',
          {
            class: 'btn btn-primary',
            target: '_blank',
            href: `/print.html?id=${encodeURIComponent(activeId)}&${qs.toString()}&lang=${getLang()}`,
          },
          'Печать / PDF'
        )
      )
    );

    const reportSel = h(
      'select',
      {
        class: 'input',
        style: { minWidth: '340px' },
        onchange: (e) => {
          activeId = e.target.value;
          draw();
        },
      },
      defs.map((d) => h('option', { value: d.id, selected: d.id === activeId }, t(d.titleKey)))
    );

    const extraControls = [];
    if (activeId === 'individual') {
      extraControls.push(
        h(
          'select',
          {
            class: 'input',
            onchange: (e) => { teacherId = Number(e.target.value); draw(); },
          },
          teachers.map((tc) => h('option', { value: tc.id, selected: tc.id === teacherId }, tc.full_name))
        )
      );
    }
    if (activeId === 'compare') {
      extraControls.push(
        h(
          'select',
          {
            class: 'input',
            onchange: (e) => { compareId = Number(e.target.value); draw(); },
          },
          ctx.state.variants.map((v) => h('option', { value: v.id, selected: v.id === compareId }, `Сравнить с: ${v.name} (v${v.version})`))
        )
      );
    }

    const bar = h(
      'div',
      { class: 'sheet-panel' },
      h('div', { class: 'filters-bar', style: { marginBottom: 0 } }, h('span', { class: 'small-caps' }, 'Форма отчёта:'), reportSel, ...extraControls)
    );

    let compareExtra = null;
    if (activeId === 'compare' && data.meta?.metrics) {
      const m1 = data.meta.metrics.v1;
      const m2 = data.meta.metrics.v2;
      compareExtra = h(
        'div',
        { class: 'sheet-panel' },
        h('div', { class: 'sheet-panel-title' }, h('span', null, `Сводка сравнения (совпадение назначений: ${data.meta.matchPct}%)`)),
        h(
          'div',
          { class: 'two-col' },
          h(
            'div',
            null,
            h('strong', null, data.meta.variant.name),
            h('div', { class: 'mono', style: { marginTop: '4px' } }, `Распр.: ${m1.pctAssigned}% · Перегрузок: ${m1.overloads} · Недоборов: ${m1.underloads} · σ загрузки: ${m1.fillStd}%`)
          ),
          h(
            'div',
            null,
            h('strong', null, data.meta.compareVariant.name),
            h('div', { class: 'mono', style: { marginTop: '4px' } }, `Распр.: ${m2.pctAssigned}% · Перегрузок: ${m2.overloads} · Недоборов: ${m2.underloads} · σ загрузки: ${m2.fillStd}%`)
          )
        )
      );
    }

    const mainTable = renderTable({
      columns: data.columns || [],
      rows: data.rows || [],
      totals: data.totals || null,
    });

    let diffsTable = null;
    if (activeId === 'compare' && data.meta?.diffs?.length) {
      diffsTable = h(
        'div',
        { style: { marginTop: '18px' } },
        h('div', { class: 'small-caps', style: { marginBottom: '6px' } }, `Отличающиеся назначения (${data.meta.diffs.length})`),
        renderTable({
          columns: [
            { key: 'discipline', label: 'Дисциплина' },
            { key: 'group_code', label: 'Группа' },
            { key: 'part', label: 'Вид' },
            { key: 'hours', label: 'Часы', align: 'right' },
            { key: 'v1_teacher', label: data.meta.variant.name },
            { key: 'v2_teacher', label: data.meta.compareVariant.name },
          ],
          rows: data.meta.diffs,
        })
      );
    }

    container.appendChild(head);
    container.appendChild(bar);
    if (compareExtra) container.appendChild(compareExtra);
    container.appendChild(mainTable);
    if (diffsTable) container.appendChild(diffsTable);
  }

  await draw();
  return container;
}
