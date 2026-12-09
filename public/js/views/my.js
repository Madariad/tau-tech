import { api } from '../api.js';
import { t, getLang } from '../i18n.js';
import { h, stamp, loadRuler, renderTable, fmtHours, fmtDate, toast } from '../ui.js';

export async function renderMy(ctx) {
  const variant = ctx.variant;
  const tid = ctx.state.user.teacher_id;
  if (!variant || !tid) {
    return h(
      'div',
      null,
      h('div', { class: 'page-head' }, h('h1', null, t('nav.my'))),
      h('div', { class: 'sheet-panel' }, 'К вашей учётной записи не привязана карточка преподавателя или отсутствует вариант нагрузки.')
    );
  }

  const container = h('div', null);

  async function draw() {
    container.innerHTML = '';
    const [repRes, tRes, remRes] = await Promise.all([
      api.get(`/api/reports/individual?variant=${variant.id}&teacher=${tid}`),
      api.get(`/api/teachers/${tid}`),
      api.get(`/api/variants/${variant.id}/remarks`),
    ]);

    const tc = tRes.teacher;
    const normInfo = repRes.meta?.normInfo || { norm: tc.norm, min: tc.min_norm, max: tc.max_norm };
    const sem1 = repRes.meta?.sem1 || 0;
    const sem2 = repRes.meta?.sem2 || 0;
    const myRemarks = (remRes.remarks || []).filter((r) => Number(r.teacher_id) === Number(tid));

    const head = h(
      'div',
      { class: 'page-head' },
      h('div', null, h('div', { class: 'small-caps' }, `${variant.name} · v${variant.version}`), h('h1', null, tc.full_name)),
      h(
        'div',
        { class: 'page-actions' },
        stamp(variant.status),
        h('a', { class: 'btn btn-secondary', href: `/api/reports/individual/xlsx?variant=${variant.id}&teacher=${tid}` }, 'Экспорт XLSX'),
        h('a', { class: 'btn btn-primary', target: '_blank', href: `/print.html?id=individual&variant=${variant.id}&teacher=${tid}&lang=${getLang()}` }, 'Печать / PDF')
      )
    );

    const summaryPanel = h(
      'div',
      { class: 'sheet-panel' },
      h(
        'div',
        { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '16px', marginBottom: '14px' } },
        h('div', null, h('div', { class: 'small-caps' }, 'Должность / ставка'), h('strong', null, `${tc.position} (${tc.effective_rate})`)),
        h('div', null, h('div', { class: 'small-caps' }, 'I семестр'), h('strong', { class: 'mono', style: { fontSize: '18px' } }, `${fmtHours(sem1)} ч`)),
        h('div', null, h('div', { class: 'small-caps' }, 'II семестр'), h('strong', { class: 'mono', style: { fontSize: '18px' } }, `${fmtHours(sem2)} ч`)),
        h('div', null, h('div', { class: 'small-caps' }, 'Итого / Норма'), h('strong', { class: 'mono', style: { fontSize: '18px' } }, `${fmtHours(sem1 + sem2)} / ${fmtHours(normInfo.norm)} ч`))
      ),
      loadRuler({ sem1, sem2, min: normInfo.min, norm: normInfo.norm, max: normInfo.max })
    );

    const loadTable = renderTable({
      columns: repRes.columns || [],
      rows: repRes.rows || [],
      totals: repRes.totals || null,
      emptyText: 'В данном варианте нагрузка ещё не назначена.',
    });

    const remInp = h('input', { class: 'input', type: 'text', placeholder: 'Укажите замечание или пожелание по вашей нагрузке...' });
    const remarkPanel = h(
      'div',
      { class: 'sheet-panel', style: { marginTop: '18px' } },
      h('div', { class: 'sheet-panel-title' }, h('span', null, 'Согласование индивидуальной нагрузки')),
      h(
        'div',
        { class: 'filters-bar' },
        remInp,
        h(
          'button',
          {
            class: 'btn btn-secondary',
            onclick: async () => {
              if (!remInp.value.trim()) {
                toast('Введите текст замечания', 'error');
                return;
              }
              await api.post(`/api/variants/${variant.id}/remarks`, { kind: 'remark', text: remInp.value.trim() });
              toast('Замечание отправлено заведующему кафедрой', 'ok');
              draw();
            },
          },
          'Отправить замечание'
        ),
        h(
          'button',
          {
            class: 'btn btn-primary',
            onclick: async () => {
              await api.post(`/api/variants/${variant.id}/remarks`, { kind: 'agree', text: 'Согласен с распределённой нагрузкой' });
              toast('Согласие зафиксировано', 'ok');
              draw();
            },
          },
          'Согласен с нагрузкой'
        )
      ),
      renderTable({
        columns: [
          { key: 'at', label: 'Дата', render: (r) => fmtDate(r.at) },
          { key: 'kind', label: 'Статус', render: (r) => (r.kind === 'agree' ? 'Согласовано' : 'Замечание') },
          { key: 'text', label: 'Текст' },
        ],
        rows: myRemarks,
        emptyText: 'Отзывов и согласований пока нет.',
      })
    );

    container.appendChild(head);
    container.appendChild(summaryPanel);
    container.appendChild(loadTable);
    container.appendChild(remarkPanel);
  }

  await draw();
  return container;
}
