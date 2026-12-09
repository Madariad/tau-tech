import { api } from '../api.js';
import { t, roleLabel } from '../i18n.js';
import { h, renderTable, toast, openModal, closeModal, fmtDate } from '../ui.js';

export async function renderSettings(ctx) {
  const container = h('div', null);

  async function draw() {
    container.innerHTML = '';
    const [sRes, uRes, bRes, tRes] = await Promise.all([
      api.get('/api/settings'),
      api.get('/api/users'),
      api.get('/api/admin/backups'),
      api.get('/api/teachers'),
    ]);

    const s = sRes.settings;
    const users = uRes.users || [];
    const backups = bRes.backups || [];
    const teachers = tRes.teachers || [];

    const head = h(
      'div',
      { class: 'page-head' },
      h('div', null, h('div', { class: 'small-caps' }, 'Параметры алгоритма, роли доступа и резервное копирование'), h('h1', null, t('nav.settings')))
    );

    const wSumEl = h('strong', { class: 'mono' }, '');
    const updateWSum = () => {
      const sum = Object.values(s.weights).reduce((a, b) => a + Number(b || 0), 0);
      wSumEl.textContent = `Сумма весов: ${sum}%`;
    };

    const weightField = (label, key) =>
      h(
        'div',
        { class: 'field' },
        h('label', null, label),
        h('input', {
          class: 'input mono',
          type: 'number',
          min: 0,
          max: 100,
          value: s.weights[key],
          oninput: (e) => {
            s.weights[key] = Number(e.target.value || 0);
            updateWSum();
          },
        })
      );

    const numField = (label, key, step = '1') =>
      h(
        'div',
        { class: 'field' },
        h('label', null, label),
        h('input', {
          class: 'input mono',
          type: 'number',
          step,
          value: s[key],
          oninput: (e) => { s[key] = Number(e.target.value || 0); },
        })
      );

    const selField = (label, key, opts) =>
      h(
        'div',
        { class: 'field' },
        h('label', null, label),
        h(
          'select',
          {
            class: 'input',
            onchange: (e) => {
              const v = e.target.value;
              s[key] = v === 'true' ? true : v === 'false' ? false : v;
            },
          },
          opts.map((o) => h('option', { value: String(o.val), selected: String(s[key]) === String(o.val) }, o.label))
        )
      );

    updateWSum();

    const settingsPanel = h(
      'div',
      { class: 'sheet-panel' },
      h('div', { class: 'sheet-panel-title' }, h('span', null, 'Весовые коэффициенты и нормативы'), wSumEl),
      h(
        'div',
        { class: 'form-grid' },
        weightField('Соответствие профиля (%)', 'profile'),
        weightField('Образование и квалификация (%)', 'education'),
        weightField('Ученая степень / звание (%)', 'degree'),
        weightField('Опыт преподавания (%)', 'experience'),
        weightField('Соблюдение нормы (%)', 'norm'),
        weightField('Преемственность (%)', 'continuity')
      ),
      h(
        'div',
        { class: 'form-grid', style: { marginTop: '14px', paddingTop: '14px', borderTop: '1px solid var(--rule)' } },
        numField('Базовая норма на 1,0 ставки (ч)', 'baseNorm'),
        numField('Нижний порог (доля от нормы)', 'minPct', '0.01'),
        numField('Верхний порог (доля от нормы)', 'maxPct', '0.01'),
        numField('Потолок ставки (кап)', 'maxRateCap', '0.05'),
        numField('Ставка зав. кафедрой', 'headRate', '0.05'),
        numField('Макс. подгруппы (студентов)', 'maxSectionSize'),
        numField('Макс. доля в одном семестре', 'semesterMaxShare', '0.05'),
        selField('Правило допуска к лекциям', 'lectureRule', [
          { val: 'degree_or_title', label: 'Степень PhD/канд/д-р или звание доцент/проф.' },
          { val: 'any', label: 'Без ограничения по степени' },
        ]),
        selField('Пустая степень в справочнике', 'unknownDegreePolicy', [
          { val: 'warn', label: 'Разрешать с предупреждением' },
          { val: 'forbid', label: 'Запрещать как отсутствие степени' },
        ]),
        selField('Отсутствие записи в матрице', 'noDataPolicy', [
          { val: 'forbid', label: 'Запрещать назначение' },
          { val: 'allow', label: 'Допускать (с понижением балла)' },
        ]),
        selField('Объединение малых групп <=36', 'autoMergeGroups', [
          { val: true, label: 'Включено' },
          { val: false, label: 'Отключено' },
        ]),
        selField('Передача на согласование с остатком часов', 'allowSubmitWithUnassigned', [
          { val: true, label: 'Разрешена' },
          { val: false, label: 'Запрещена' },
        ])
      ),
      h(
        'div',
        { style: { marginTop: '16px', display: 'flex', justifyContent: 'flex-end' } },
        h(
          'button',
          {
            class: 'btn btn-primary',
            onclick: async () => {
              await api.put('/api/settings', s);
              toast('Настройки алгоритма сохранены', 'ok');
            },
          },
          'Сохранить настройки'
        )
      )
    );

    function openUserModal(existing = null) {
      const form = existing ? { ...existing, password: '' } : { login: '', name: '', role: 'planner', password: '', teacher_id: null };
      const lInp = h('input', { class: 'input', value: form.login, disabled: Boolean(existing), oninput: (e) => { form.login = e.target.value; } });
      const nInp = h('input', { class: 'input', value: form.name, oninput: (e) => { form.name = e.target.value; } });
      const pInp = h('input', { class: 'input', type: 'password', placeholder: existing ? 'Оставьте пустым без смены' : '', oninput: (e) => { form.password = e.target.value; } });
      const rSel = h(
        'select',
        { class: 'input', onchange: (e) => { form.role = e.target.value; } },
        ['admin', 'head', 'planner', 'dean', 'teacher', 'observer'].map((r) => h('option', { value: r, selected: form.role === r }, roleLabel(r)))
      );
      const tSel = h(
        'select',
        { class: 'input', onchange: (e) => { form.teacher_id = e.target.value ? Number(e.target.value) : null; } },
        h('option', { value: '' }, '— Не связан с ППС —'),
        teachers.map((tc) => h('option', { value: tc.id, selected: Number(form.teacher_id) === tc.id }, tc.full_name))
      );

      openModal({
        title: existing ? `Редактирование: ${existing.login}` : 'Новый пользователь',
        body: h(
          'div',
          { class: 'form-grid' },
          h('div', { class: 'field' }, h('label', null, 'Логин'), lInp),
          h('div', { class: 'field' }, h('label', null, 'Ф.И.О. / Отображаемое имя'), nInp),
          h('div', { class: 'field' }, h('label', null, 'Роль'), rSel),
          h('div', { class: 'field' }, h('label', null, 'Пароль'), pInp),
          h('div', { class: 'field' }, h('label', null, 'Привязка к карточке ППС'), tSel)
        ),
        actions: [
          h('button', { class: 'btn btn-secondary', onclick: closeModal }, 'Отмена'),
          h(
            'button',
            {
              class: 'btn btn-primary',
              onclick: async () => {
                try {
                  if (existing) await api.put(`/api/users/${existing.id}`, form);
                  else await api.post('/api/users', form);
                  closeModal();
                  toast('Пользователь сохранён', 'ok');
                  draw();
                } catch (err) {
                  toast(err.message, 'error');
                }
              },
            },
            'Сохранить'
          ),
        ],
      });
    }

    const usersPanel = h(
      'div',
      { class: 'sheet-panel' },
      h(
        'div',
        { class: 'sheet-panel-title' },
        h('span', null, 'Пользователи и роли'),
        h('button', { class: 'btn btn-secondary btn-sm', onclick: () => openUserModal() }, '+ Создать пользователя')
      ),
      renderTable({
        columns: [
          { key: 'login', label: 'Логин', render: (r) => h('span', { class: 'mono' }, r.login) },
          { key: 'name', label: 'Имя' },
          { key: 'role', label: 'Роль', render: (r) => roleLabel(r.role) },
          { key: 'teacher_name', label: 'Связанный ППС', render: (r) => r.teacher_name || '—' },
          {
            key: 'act',
            label: '',
            render: (r) => h('button', { class: 'btn btn-secondary btn-sm', onclick: () => openUserModal(r) }, 'Изм.'),
          },
        ],
        rows: users,
      })
    );

    const backupPanel = h(
      'div',
      { class: 'sheet-panel' },
      h(
        'div',
        { class: 'sheet-panel-title' },
        h('span', null, 'Резервное копирование базы данных (SQLite VACUUM INTO)'),
        h(
          'button',
          {
            class: 'btn btn-primary btn-sm',
            onclick: async () => {
              const res = await api.post('/api/admin/backup');
              toast(`Создана резервная копия: ${res.backup.name}`, 'ok');
              draw();
            },
          },
          'Создать резервную копию'
        )
      ),
      renderTable({
        columns: [
          { key: 'name', label: 'Файл копии', render: (r) => h('span', { class: 'mono' }, r.name) },
          { key: 'created_at', label: 'Дата создания', render: (r) => fmtDate(r.created_at) },
          { key: 'size', label: 'Размер (КБ)', align: 'right', render: (r) => Math.round(r.size / 1024) },
          {
            key: 'dl',
            label: '',
            render: (r) => h('a', { class: 'btn btn-secondary btn-sm', href: `/api/admin/backups/${encodeURIComponent(r.name)}` }, 'Скачать'),
          },
        ],
        rows: backups,
        emptyText: 'Резервных копий ещё нет.',
      })
    );

    container.appendChild(head);
    container.appendChild(settingsPanel);
    container.appendChild(usersPanel);
    container.appendChild(backupPanel);
  }

  await draw();
  return container;
}
