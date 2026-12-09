import { api } from '../api.js';
import { t } from '../i18n.js';
import { h, loadRuler, renderTable, toast } from '../ui.js';

export async function renderTeachers(ctx) {
  const container = h('div', null);
  let search = '';
  let statusFilter = 'all';

  async function draw() {
    container.innerHTML = '';
    const [tRes, lRes] = await Promise.all([
      api.get('/api/teachers?all=1'),
      ctx.variant ? api.get(`/api/variants/${ctx.variant.id}/teachers-load`) : Promise.resolve({ teachers_load: [] }),
    ]);

    const loadById = new Map((lRes.teachers_load || []).map((x) => [x.id, x]));
    let rows = (tRes.teachers || []).map((tc) => ({
      ...tc,
      load: loadById.get(tc.id) || { sem1: 0, sem2: 0, total: 0 },
    }));

    if (statusFilter === 'active') rows = rows.filter((r) => r.active !== 0);
    else if (statusFilter === 'review') rows = rows.filter((r) => r.needs_review);
    if (search) {
      const q = search.toLowerCase();
      rows = rows.filter((r) => r.full_name.toLowerCase().includes(q) || (r.position || '').toLowerCase().includes(q));
    }

    const head = h(
      'div',
      { class: 'page-head' },
      h('div', null, h('div', { class: 'small-caps' }, 'Профессорско-преподавательский состав'), h('h1', null, t('nav.teachers'))),
      h(
        'div',
        { class: 'page-actions' },
        h('button', { class: 'btn btn-primary', onclick: () => { location.hash = '#/teachers/new'; } }, '+ Добавить преподавателя')
      )
    );

    const filters = h(
      'div',
      { class: 'filters-bar' },
      h('input', {
        class: 'input',
        type: 'search',
        placeholder: 'Поиск по Ф.И.О. или должности...',
        value: search,
        oninput: (e) => { search = e.target.value; drawFiltered(); },
      }),
      h(
        'select',
        {
          class: 'input',
          value: statusFilter,
          onchange: (e) => { statusFilter = e.target.value; draw(); },
        },
        h('option', { value: 'all', selected: statusFilter === 'all' }, 'Все записи'),
        h('option', { value: 'active', selected: statusFilter === 'active' }, 'Только активные'),
        h('option', { value: 'review', selected: statusFilter === 'review' }, 'Требует проверки')
      )
    );

    const tableWrap = h('div', null);
    function drawFiltered() {
      tableWrap.innerHTML = '';
      let filtered = rows;
      if (search) {
        const q = search.toLowerCase();
        filtered = rows.filter((r) => r.full_name.toLowerCase().includes(q) || (r.position || '').toLowerCase().includes(q));
      }
      tableWrap.appendChild(
        renderTable({
          columns: [
            {
              key: 'full_name',
              label: 'Ф.И.О.',
              render: (r) =>
                h(
                  'div',
                  null,
                  h('strong', null, r.full_name),
                  r.is_head ? h('span', { class: 'marker marker-ok', style: { marginLeft: '6px' } }, 'Зав.каф.') : null,
                  r.needs_review ? h('span', { class: 'marker marker-warn', style: { marginLeft: '6px' } }, 'Проверить') : null,
                  r.active === 0 ? h('span', { class: 'marker marker-err', style: { marginLeft: '6px' } }, 'Архив') : null
                ),
            },
            { key: 'position', label: 'Должность' },
            { key: 'degree', label: 'Степень / Звание', render: (r) => [r.degree, r.title].filter((x) => x && x !== '-').join(' / ') || '—' },
            { key: 'staff_status', label: 'Статус' },
            { key: 'effective_rate', label: 'Ставка', align: 'right' },
            { key: 'languages', label: 'Языки', render: (r) => (r.languages || []).join(', ') },
            {
              key: 'ruler',
              label: 'Нагрузка по норме',
              render: (r) => loadRuler({ sem1: r.load.sem1, sem2: r.load.sem2, min: r.min_norm, norm: r.norm, max: r.max_norm }),
            },
            {
              key: 'actions',
              label: '',
              render: (r) =>
                h(
                  'button',
                  {
                    class: 'btn btn-secondary btn-sm',
                    onclick: (e) => { e.stopPropagation(); location.hash = `#/teachers/${r.id}`; },
                  },
                  'Профиль'
                ),
            },
          ],
          rows: filtered,
          onRowClick: (r) => { location.hash = `#/teachers/${r.id}`; },
        })
      );
    }

    drawFiltered();
    container.appendChild(head);
    container.appendChild(filters);
    container.appendChild(tableWrap);
  }

  await draw();
  return container;
}
