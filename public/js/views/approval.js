import { api } from '../api.js';
import { t, roleLabel } from '../i18n.js';
import { h, stamp, fmtDate, renderTable, toast } from '../ui.js';

export async function renderApproval(ctx) {
  const variant = ctx.variant;
  if (!variant) {
    return h('div', null, h('div', { class: 'page-head' }, h('h1', null, t('nav.approval'))), h('div', { class: 'sheet-panel' }, 'Нет активного варианта.'));
  }

  const container = h('div', null);
  const role = ctx.state.user.role;
  const isHead = ['head', 'admin'].includes(role);
  const isDean = ['dean', 'admin'].includes(role);

  async function draw() {
    container.innerHTML = '';
    const [vRes, chRes, remRes, tRes] = await Promise.all([
      api.get(`/api/variants/${variant.id}`),
      api.get(`/api/variants/${variant.id}/changes`),
      api.get(`/api/variants/${variant.id}/remarks`),
      api.get('/api/teachers'),
    ]);

    const v = vRes.variant;
    const teacherMap = new Map((tRes.teachers || []).map((x) => [x.id, x.full_name]));
    const pendingChanges = (chRes.changes || []).filter((c) => c.state === 'pending');
    const remarks = remRes.remarks || [];

    const head = h(
      'div',
      { class: 'page-head' },
      h('div', null, h('div', { class: 'small-caps' }, `${v.name} · v${v.version}`), h('h1', null, t('nav.approval'))),
      h('div', { class: 'page-actions' }, stamp(v.status))
    );

    const commentBox = h('textarea', { class: 'input', rows: 2, placeholder: 'Комментарий к решению (обязателен при возврате на доработку)...' });

    const doTransition = async (action) => {
      try {
        const res = await api.post(`/api/variants/${v.id}/transition`, { action, comment: commentBox.value.trim() });
        toast('Статус варианта обновлён', 'ok');
        await ctx.refreshContext();
        if (res.variant && action === 'new_version') {
          ctx.state.variantId = res.variant.id;
          localStorage.setItem('ais_variant', String(res.variant.id));
        }
        ctx.rerender();
      } catch (err) {
        toast(err.message, 'error');
      }
    };

    const actionBtns = [];
    if (isHead && ['draft', 'conflicts', 'returned'].includes(v.status) && v.kind === 'working') {
      actionBtns.push(h('button', { class: 'btn btn-primary', onclick: () => doTransition('submit') }, 'Передать на согласование'));
    }
    if (isDean && v.status === 'submitted') {
      actionBtns.push(h('button', { class: 'btn btn-primary', onclick: () => doTransition('agree') }, 'Согласовать (Деканат)'));
    }
    if (isDean && ['submitted', 'agreed'].includes(v.status)) {
      actionBtns.push(h('button', { class: 'btn btn-accent', onclick: () => doTransition('return') }, 'Вернуть на доработку'));
    }
    if (isHead && v.status === 'agreed') {
      actionBtns.push(h('button', { class: 'btn btn-primary', onclick: () => doTransition('approve') }, 'Утвердить распределение'));
    }
    if (['head', 'planner', 'admin'].includes(role) && ['approved', 'archived'].includes(v.status)) {
      actionBtns.push(h('button', { class: 'btn btn-secondary', onclick: () => doTransition('new_version') }, 'Создать новую версию'));
    }

    const wfPanel = h(
      'div',
      { class: 'sheet-panel' },
      h('div', { class: 'sheet-panel-title' }, h('span', null, 'Управление жизненным циклом документа')),
      h('div', { class: 'field', style: { marginBottom: '12px' } }, h('label', null, 'Комментарий к переходу'), commentBox),
      h('div', { style: { display: 'flex', gap: '10px', flexWrap: 'wrap' } }, actionBtns.length ? actionBtns : h('span', { class: 'text-muted' }, 'Для вашей роли нет доступных переходов в текущем статусе.'))
    );

    const pendingPanel = h(
      'div',
      { class: 'sheet-panel' },
      h('div', { class: 'sheet-panel-title' }, h('span', null, `Изменения на утверждении заведующего (${pendingChanges.length})`)),
      renderTable({
        columns: [
          { key: 'at', label: 'Дата', render: (r) => fmtDate(r.at) },
          { key: 'user_name', label: 'Автор' },
          { key: 'unit_key', label: 'Единица', render: (r) => r.unit_label || r.unit_key },
          {
            key: 'after',
            label: 'Предлагаемый преподаватель',
            render: (r) => (r.after?.teacher_id ? teacherMap.get(Number(r.after.teacher_id)) || `#${r.after.teacher_id}` : 'Снятие назначения'),
          },
          { key: 'comment', label: 'Комментарий' },
          {
            key: 'act',
            label: 'Решение',
            render: (r) =>
              isHead
                ? h(
                    'div',
                    { style: { display: 'flex', gap: '6px' } },
                    h(
                      'button',
                      {
                        class: 'btn btn-primary btn-sm',
                        onclick: async () => {
                          await api.post(`/api/changes/${r.id}/approve`);
                          toast('Изменение утверждено и применено', 'ok');
                          draw();
                        },
                      },
                      'Утвердить'
                    ),
                    h(
                      'button',
                      {
                        class: 'btn btn-secondary btn-sm',
                        onclick: async () => {
                          await api.post(`/api/changes/${r.id}/reject`);
                          toast('Изменение отклонено', 'info');
                          draw();
                        },
                      },
                      'Отклонить'
                    )
                  )
                : 'Ожидает зав. кафедрой',
          },
        ],
        rows: pendingChanges,
        emptyText: 'Нет предложений, ожидающих утверждения.',
      })
    );

    const remInput = h('input', { class: 'input', type: 'text', placeholder: 'Оставить замечание по распределению...' });
    const remarksPanel = h(
      'div',
      { class: 'sheet-panel' },
      h('div', { class: 'sheet-panel-title' }, h('span', null, 'Замечания и согласования')),
      h(
        'div',
        { class: 'filters-bar' },
        remInput,
        h(
          'button',
          {
            class: 'btn btn-secondary',
            onclick: async () => {
              if (!remInput.value.trim()) return;
              await api.post(`/api/variants/${v.id}/remarks`, { kind: 'remark', text: remInput.value.trim() });
              toast('Замечание добавлено', 'ok');
              draw();
            },
          },
          'Добавить замечание'
        )
      ),
      renderTable({
        columns: [
          { key: 'at', label: 'Дата', render: (r) => fmtDate(r.at) },
          { key: 'user_name', label: 'Автор', render: (r) => `${r.user_name || ''} (${roleLabel(r.user_role || '')})` },
          { key: 'kind', label: 'Тип', render: (r) => (r.kind === 'agree' ? 'Согласовано' : 'Замечание') },
          { key: 'text', label: 'Содержание' },
        ],
        rows: remarks,
        emptyText: 'Замечаний пока нет.',
      })
    );

    container.appendChild(head);
    container.appendChild(wfPanel);
    container.appendChild(pendingPanel);
    container.appendChild(remarksPanel);
  }

  await draw();
  return container;
}
