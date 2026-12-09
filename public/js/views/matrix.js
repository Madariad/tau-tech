import { api } from '../api.js';
import { t } from '../i18n.js';
import { h, toast } from '../ui.js';

const CYCLE = ['priority', 'allowed', 'approval', 'forbidden', 'unknown'];
const CODE_MAP = {
  priority: { text: 'П+', cls: 'mc-priority', title: 'Разрешено с приоритетом' },
  allowed: { text: 'Д', cls: 'mc-allowed', title: 'Разрешено' },
  approval: { text: 'С', cls: 'mc-approval', title: 'После согласования' },
  forbidden: { text: '×', cls: 'mc-forbidden', title: 'Запрещено' },
  unknown: { text: '·', cls: 'mc-unknown', title: 'Нет данных' },
};
const PRIO_CYCLE = ['high', 'mid', 'low'];
const PRIO_LABEL = { high: 'Выс.', mid: 'Сред.', low: 'Низ.' };

export async function renderMatrix(ctx) {
  const container = h('div', null);
  let axis = 'discipline'; // 'discipline' | 'teacher'
  let selectedId = null;

  const [tRes, dRes, cRes] = await Promise.all([
    api.get('/api/teachers'),
    api.get(`/api/disciplines?year=${ctx.state.yearId || 1}`),
    api.get('/api/competence'),
  ]);

  const teachers = tRes.teachers || [];
  const disciplines = dRes.disciplines || [];
  const compMap = new Map();
  for (const c of cRes.competence || []) {
    compMap.set(`${c.teacher_id}:${c.discipline_id}`, c);
  }

  const canEdit = ['admin', 'head', 'planner'].includes(ctx.state.user.role);

  function getComp(tid, did) {
    return (
      compMap.get(`${tid}:${did}`) || {
        teacher_id: tid,
        discipline_id: did,
        lecture: 'unknown',
        practice: 'unknown',
        lab: 'unknown',
        other: 'unknown',
        level_master: 0,
        level_doctoral: 0,
        priority: 'mid',
        experience_years: 0,
        taught_before: 0,
      }
    );
  }

  async function savePatch(tid, did, patch) {
    if (!canEdit) return;
    try {
      const res = await api.put('/api/competence', { teacher_id: tid, discipline_id: did, patch });
      compMap.set(`${tid}:${did}`, res.competence);
      draw();
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  function draw() {
    container.innerHTML = '';
    if (axis === 'discipline' && !selectedId && disciplines[0]) selectedId = disciplines[0].id;
    if (axis === 'teacher' && !selectedId && teachers[0]) selectedId = teachers[0].id;

    const head = h(
      'div',
      { class: 'page-head' },
      h('div', null, h('div', { class: 'small-caps' }, 'Таблица допуска к дисциплинам и видам занятий'), h('h1', null, t('nav.matrix'))),
      h(
        'div',
        { class: 'page-actions' },
        h('span', { class: 'small-caps' }, 'П+ приоритет · Д разрешено · С согласование · × запрещено · · нет данных')
      )
    );

    const axisSelect = h(
      'select',
      {
        class: 'input',
        onchange: (e) => {
          axis = e.target.value;
          selectedId = null;
          draw();
        },
      },
      h('option', { value: 'discipline', selected: axis === 'discipline' }, 'По дисциплине (строки — ППС)'),
      h('option', { value: 'teacher', selected: axis === 'teacher' }, 'По преподавателю (строки — дисциплины)')
    );

    const entitySelect = h(
      'select',
      {
        class: 'input',
        style: { minWidth: '320px', maxWidth: '520px' },
        onchange: (e) => {
          selectedId = Number(e.target.value);
          draw();
        },
      },
      (axis === 'discipline' ? disciplines : teachers).map((item) =>
        h(
          'option',
          { value: item.id, selected: item.id === selectedId },
          axis === 'discipline' ? `${item.name}${item.generic ? ' [общ.]' : ''}` : `${item.full_name} (${item.position})`
        )
      )
    );

    let metaPanel = null;
    if (axis === 'discipline' && selectedId) {
      const disc = disciplines.find((d) => d.id === selectedId);
      if (disc) {
        const areaInp = h('input', {
          class: 'input',
          style: { width: '240px' },
          value: disc.area || '',
          placeholder: 'Предметная область (напр. программирование)',
        });
        metaPanel = h(
          'div',
          { class: 'filters-bar', style: { marginBottom: 0 } },
          h('span', { class: 'small-caps' }, 'Профиль:'),
          areaInp,
          canEdit
            ? h(
                'button',
                {
                  class: 'btn btn-secondary btn-sm',
                  onclick: async () => {
                    const res = await api.put(`/api/disciplines/${disc.id}`, { area: areaInp.value });
                    disc.area = res.discipline.area;
                    toast('Профиль дисциплины обновлён', 'ok');
                  },
                },
                'Сохранить профиль'
              )
            : null
        );
      }
    }

    const controlsBar = h('div', { class: 'sheet-panel' }, h('div', { class: 'filters-bar', style: { marginBottom: metaPanel ? '12px' : 0 } }, axisSelect, entitySelect), metaPanel);

    const rowList = axis === 'discipline' ? teachers : disciplines;
    const trs = rowList.map((rowItem) => {
      const tid = axis === 'discipline' ? rowItem.id : selectedId;
      const did = axis === 'discipline' ? selectedId : rowItem.id;
      const c = getComp(tid, did);

      const statusCell = (field) => {
        const cur = c[field] || 'unknown';
        const info = CODE_MAP[cur] || CODE_MAP.unknown;
        return h(
          'td',
          {
            class: `matrix-cell ${info.cls}`,
            title: `${info.title} (нажмите для переключения)`,
            onclick: () => {
              const next = CYCLE[(CYCLE.indexOf(cur) + 1) % CYCLE.length];
              savePatch(tid, did, { [field]: next });
            },
          },
          info.text
        );
      };

      const boolCell = (field) => {
        const val = Boolean(c[field]);
        return h(
          'td',
          {
            class: `matrix-cell ${val ? 'mc-priority' : 'mc-unknown'}`,
            onclick: () => savePatch(tid, did, { [field]: val ? 0 : 1 }),
          },
          val ? 'Да' : 'Нет'
        );
      };

      return h(
        'tr',
        null,
        h(
          'td',
          null,
          h('strong', null, axis === 'discipline' ? rowItem.full_name : rowItem.name),
          axis === 'discipline' ? h('div', { class: 'small-caps' }, rowItem.position) : null
        ),
        statusCell('lecture'),
        statusCell('practice'),
        statusCell('lab'),
        statusCell('other'),
        boolCell('level_master'),
        boolCell('level_doctoral'),
        h(
          'td',
          {
            class: 'matrix-cell',
            onclick: () => {
              const next = PRIO_CYCLE[(PRIO_CYCLE.indexOf(c.priority) + 1) % PRIO_CYCLE.length];
              savePatch(tid, did, { priority: next });
            },
          },
          PRIO_LABEL[c.priority] || 'Сред.'
        ),
        h(
          'td',
          { style: { width: '76px' } },
          h('input', {
            class: 'input mono',
            type: 'number',
            min: 0,
            step: 0.5,
            style: { padding: '3px 6px', textAlign: 'right' },
            value: c.experience_years || 0,
            disabled: !canEdit,
            onchange: (e) => savePatch(tid, did, { experience_years: Number(e.target.value || 0) }),
          })
        ),
        boolCell('taught_before')
      );
    });

    const table = h(
      'div',
      { class: 'table-wrap' },
      h(
        'table',
        { class: 'ledger-table' },
        h(
          'thead',
          null,
          h(
            'tr',
            null,
            h('th', null, axis === 'discipline' ? 'Преподаватель' : 'Дисциплина'),
            h('th', { style: { textAlign: 'center' } }, 'Лекция'),
            h('th', { style: { textAlign: 'center' } }, 'Практика'),
            h('th', { style: { textAlign: 'center' } }, 'Лаб.'),
            h('th', { style: { textAlign: 'center' } }, 'Прочее'),
            h('th', { style: { textAlign: 'center' } }, 'Магистр.'),
            h('th', { style: { textAlign: 'center' } }, 'Доктор.'),
            h('th', { style: { textAlign: 'center' } }, 'Приор.'),
            h('th', { class: 'num' }, 'Опыт (г.)'),
            h('th', { style: { textAlign: 'center' } }, 'Вёл ранее')
          )
        ),
        h('tbody', null, trs)
      )
    );

    container.appendChild(head);
    container.appendChild(controlsBar);
    container.appendChild(table);
  }

  draw();
  return container;
}
