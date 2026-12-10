import { api } from '../api.js';
import { t, tMap, statusLabel, roleLabel } from '../i18n.js';
import { h, fmtDate, renderTable } from '../ui.js';

const DETAIL_LABELS = {
  login: 'Логин',
  variant_id: 'Вариант №',
  id: '№',
  pctAssigned: 'Распределено, %',
  status: 'Статус',
  import_id: 'Импорт №',
  inserted: 'Добавлено',
  updated: 'Обновлено',
  dupCount: 'Дубликатов',
  matched: 'Сопоставлено',
  unmatched: 'Не сопоставлено',
  name: 'Файл',
  unit_key: 'Единица',
  teacher_id: 'Преподаватель',
  change_id: 'Изменение №',
  remark_id: 'Замечание №',
  full_name: 'ФИО',
  role: 'Роль',
  keys: 'Параметры',
  comment: 'Комментарий',
  from: 'Из варианта №',
  to: 'В вариант №',
  clone_from: 'Копия варианта №',
  year: 'Учебный год',
  discipline_id: 'Дисциплина №',
  area: 'Область',
  generic: 'Общекафедральная',
  patch: 'Изменения',
};

const STATE_MARKER = {
  applied: 'marker-ok',
  pending: 'marker-warn',
  rejected: 'marker-err',
  undone: 'marker-err',
};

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
      const teacherNames = new Map((tRes.teachers || []).map((x) => [Number(x.id), x.full_name]));
      const fmtVal = (obj) => {
        if (!obj) return '—';
        if ('teacher_id' in obj) {
          return obj.teacher_id ? teacherNames.get(Number(obj.teacher_id)) || `#${obj.teacher_id}` : '— не назначен';
        }
        if (obj.status) return statusLabel(obj.status);
        if ('pctAssigned' in obj) {
          return `Распределено ${obj.pctAssigned}% (назначено ${obj.assignedUnits} ед., не распределено ${obj.unassignedUnits} ед.)`;
        }
        if ('locked' in obj) return obj.locked ? 'Закреплено' : 'Не закреплено';
        return Object.entries(obj).map(([k, v]) => `${k}: ${v}`).join('; ');
      };
      tableEl = renderTable({
        columns: [
          { key: 'at', label: 'Дата / время', render: (r) => fmtDate(r.at) },
          { key: 'user_name', label: 'Пользователь', render: (r) => r.user_name || 'Система' },
          { key: 'action', label: 'Действие', render: (r) => tMap('changeActions', r.action) },
          { key: 'unit_key', label: 'Единица', render: (r) => r.unit_label || r.unit_key },
          { key: 'before', label: 'Было', render: (r) => fmtVal(r.before) },
          { key: 'after', label: 'Стало', render: (r) => fmtVal(r.after) },
          {
            key: 'state',
            label: 'Состояние',
            render: (r) => h('span', { class: `marker ${STATE_MARKER[r.state] || ''}` }, tMap('changeStates', r.state)),
          },
          { key: 'comment', label: 'Комментарий' },
        ],
        rows: chRes.changes || [],
        emptyText: 'Записей об изменениях нет.',
      });
    } else if (tab === 'audit' && canAudit) {
      const [aRes, tRes] = await Promise.all([
        api.get('/api/audit?limit=150'),
        api.get('/api/teachers'),
      ]);
      const teacherNames = new Map((tRes.teachers || []).map((x) => [Number(x.id), x.full_name]));
      const fmtDetails = (details) => {
        if (!details || typeof details !== 'object') return '—';
        const parts = [];
        for (const [k, v] of Object.entries(details)) {
          if (v === null || v === undefined || v === '') continue;
          const label = DETAIL_LABELS[k] || k;
          let txt;
          if (k === 'status') txt = statusLabel(v);
          else if (k === 'teacher_id') txt = teacherNames.get(Number(v)) || `#${v}`;
          else if (k === 'role') txt = roleLabel(v);
          else if (k === 'keys' && Array.isArray(v)) txt = v.join(', ');
          else if (k === 'generic') txt = v ? 'да' : 'нет';
          else if (k === 'patch' && typeof v === 'object') txt = Object.entries(v).map(([pk, pv]) => `${pk}: ${pv}`).join(', ');
          else txt = String(v);
          parts.push(`${label}: ${txt}`);
        }
        return parts.length ? parts.join('; ') : '—';
      };
      tableEl = renderTable({
        columns: [
          { key: 'at', label: 'Дата / время', render: (r) => fmtDate(r.at) },
          {
            key: 'user_name',
            label: 'Пользователь',
            render: (r) => {
              const name = r.user_name || r.user_login || 'Система';
              return r.user_role
                ? h('div', null, h('div', null, name), h('div', { class: 'small-caps' }, roleLabel(r.user_role)))
                : name;
            },
          },
          { key: 'action', label: 'Операция', render: (r) => tMap('auditActions', r.action) },
          { key: 'entity', label: 'Объект', render: (r) => tMap('entities', r.entity) },
          { key: 'details', label: 'Подробности', render: (r) => fmtDetails(r.details) },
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
