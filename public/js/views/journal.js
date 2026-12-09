import { api } from '../api.js';
import { t } from '../i18n.js';
import { h, fmtDate, renderTable } from '../ui.js';

export async function renderJournal(ctx) {
  const variant = ctx.variant;
  const container = h('div', null);
  let tab = 'changes'; // 'changes' | 'audit'
  const canAudit = ['admin', 'head'].includes(ctx.state.user.role);

  async function draw() {
    container.innerHTML = '';
    const head = h(
      'div',
      { class: 'page-head' },
      h('div', null, h('div', { class: 'small-caps' }, variant ? `${variant.name} · v${variant.version}` : ''), h('h1', null, t('nav.journal'))),
      h(
        'div',
        { class: 'page-actions' },
        h('button', { class: `btn ${tab === 'changes' ? 'btn-primary' : 'btn-secondary'}`, onclick: () => { tab = 'changes'; draw(); } }, 'История изменений нагрузки'),
        canAudit
          ? h('button', { class: `btn ${tab === 'audit' ? 'btn-primary' : 'btn-secondary'}`, onclick: () => { tab = 'audit'; draw(); } }, 'Системный аудит')
          : null
      )
    );

    let tableEl;
    if (tab === 'changes' && variant) {
      const [chRes, tRes] = await Promise.all([
        api.get(`/api/variants/${variant.id}/changes`),
        api.get('/api/teachers'),
      ]);
      const tMap = new Map((tRes.teachers || []).map((x) => [x.id, x.full_name]));
      const fmtVal = (obj) => {
        if (!obj) return '—';
        if ('teacher_id' in obj) return obj.teacher_id ? tMap.get(Number(obj.teacher_id)) || `#${obj.teacher_id}` : '— не назначен';
        if (obj.status) return obj.status;
        return JSON.stringify(obj);
      };
      tableEl = renderTable({
        columns: [
          { key: 'at', label: 'Дата / время', render: (r) => fmtDate(r.at) },
          { key: 'user_name', label: 'Пользователь', render: (r) => r.user_name || 'Система' },
          { key: 'action', label: 'Действие' },
          { key: 'unit_key', label: 'Единица' },
          { key: 'before', label: 'Было', render: (r) => fmtVal(r.before) },
          { key: 'after', label: 'Стало', render: (r) => fmtVal(r.after) },
          { key: 'state', label: 'Состояние' },
          { key: 'comment', label: 'Комментарий' },
        ],
        rows: chRes.changes || [],
        emptyText: 'Записей об изменениях нет.',
      });
    } else if (tab === 'audit' && canAudit) {
      const aRes = await api.get('/api/audit?limit=150');
      tableEl = renderTable({
        columns: [
          { key: 'at', label: 'Дата / время', render: (r) => fmtDate(r.at) },
          { key: 'user_name', label: 'Пользователь', render: (r) => r.user_name || r.user_login || 'Система' },
          { key: 'action', label: 'Операция' },
          { key: 'entity', label: 'Объект' },
          { key: 'details', label: 'Подробности', render: (r) => h('span', { class: 'mono', style: { fontSize: '12px' } }, JSON.stringify(r.details || {})) },
        ],
        rows: aRes.audit || [],
      });
    } else {
      tableEl = h('div', { class: 'sheet-panel text-muted' }, 'Нет данных.');
    }

    container.appendChild(head);
    container.appendChild(tableEl);
  }

  await draw();
  return container;
}
