import { api } from '../api.js';
import { h, toast, fmtHours } from '../ui.js';

export async function renderTeacherEdit(ctx, idParam) {
  const isNew = idParam === 'new';
  const [teacherRes, settingsRes] = await Promise.all([
    isNew
      ? Promise.resolve({
          teacher: {
            full_name: '',
            tab_no: '',
            position: 'Старший преподаватель',
            degree: '',
            degree_profile: '',
            title: '',
            staff_status: 'штатный',
            rate: 1.0,
            extra_rate: 0,
            is_head: 0,
            norm_override: null,
            min_override: null,
            max_override: null,
            education: '',
            profile_areas: [],
            languages: ['RU'],
            levels: ['bachelor'],
            allowed_kinds: ['lecture', 'practice', 'lab', 'other'],
            unavailable_semesters: [],
            available_days: [],
            restrictions_note: '',
            admin_position: '',
            reduction_hours: 0,
            reduction_reason: '',
            active: 1,
          },
        })
      : api.get(`/api/teachers/${idParam}`),
    api.get('/api/settings'),
  ]);

  const tc = { ...teacherRes.teacher };
  const s = settingsRes.settings;

  const formEl = h('form', { class: 'sheet-panel' });
  const normPreview = h('div', { class: 'sheet-panel', style: { background: 'var(--paper)' } });

  function updateNormBox() {
    const effRate = (tc.is_head ? Number(s.headRate) : Number(tc.rate)) + Number(tc.extra_rate || 0);
    const base = Math.max(0, Number(s.baseNorm) * effRate - Number(tc.reduction_hours || 0));
    const norm = tc.norm_override !== null && tc.norm_override !== '' ? Number(tc.norm_override) : base;
    const min = tc.min_override !== null && tc.min_override !== '' ? Number(tc.min_override) : norm * Number(s.minPct);
    const cap = Number(s.baseNorm) * Number(s.maxRateCap);
    const max = tc.max_override !== null && tc.max_override !== '' ? Math.min(Number(tc.max_override), cap) : Math.min(norm * Number(s.maxPct), cap);
    normPreview.innerHTML = '';
    normPreview.appendChild(
      h(
        'div',
        { style: { display: 'flex', gap: '24px', flexWrap: 'wrap', alignItems: 'center' } },
        h('div', null, h('div', { class: 'small-caps' }, 'Расчетная ставка'), h('strong', { class: 'mono', style: { fontSize: '18px' } }, effRate.toFixed(2))),
        h('div', null, h('div', { class: 'small-caps' }, 'Годовая норма'), h('strong', { class: 'mono', style: { fontSize: '18px' } }, `${fmtHours(norm)} ч`)),
        h('div', null, h('div', { class: 'small-caps' }, 'Минимум'), h('strong', { class: 'mono' }, `${fmtHours(min)} ч`)),
        h('div', null, h('div', { class: 'small-caps' }, 'Максимум (кап 1.5 ставки)'), h('strong', { class: 'mono' }, `${fmtHours(max)} ч`))
      )
    );
  }

  function inputField(label, key, type = 'text', opts = {}) {
    const inp = h('input', {
      class: 'input',
      type,
      value: tc[key] ?? '',
      step: opts.step,
      oninput: (e) => {
        tc[key] = type === 'number' ? (e.target.value === '' ? (opts.nullable ? null : 0) : Number(e.target.value)) : e.target.value;
        updateNormBox();
      },
    });
    return h('div', { class: 'field' }, h('label', null, label), inp);
  }

  function selectField(label, key, choices) {
    const sel = h(
      'select',
      {
        class: 'input',
        onchange: (e) => {
          tc[key] = typeof choices[0]?.val === 'number' ? Number(e.target.value) : e.target.value;
          updateNormBox();
        },
      },
      choices.map((c) => h('option', { value: c.val, selected: String(tc[key]) === String(c.val) }, c.label))
    );
    return h('div', { class: 'field' }, h('label', null, label), sel);
  }

  function checkGroup(label, key, choices) {
    const set = new Set((tc[key] || []).map(String));
    return h(
      'div',
      { class: 'field' },
      h('label', null, label),
      h(
        'div',
        { style: { display: 'flex', flexWrap: 'wrap', gap: '10px', paddingTop: '4px' } },
        choices.map((c) => {
          const cb = h('input', {
            type: 'checkbox',
            checked: set.has(String(c.val)),
            onchange: (e) => {
              if (e.target.checked) set.add(String(c.val));
              else set.delete(String(c.val));
              tc[key] = choices.some((x) => typeof x.val === 'number') ? [...set].map(Number) : [...set];
            },
          });
          return h('label', { style: { display: 'inline-flex', alignItems: 'center', gap: '5px', textTransform: 'none', fontWeight: 400 } }, cb, c.label);
        })
      )
    );
  }

  formEl.appendChild(
    h(
      'div',
      { class: 'form-grid' },
      inputField('Ф.И.О.', 'full_name'),
      inputField('Табельный номер', 'tab_no'),
      selectField('Должность', 'position', [
        { val: 'Профессор', label: 'Профессор' },
        { val: 'Доцент', label: 'Доцент' },
        { val: 'Ассоциированный профессор', label: 'Ассоциированный профессор' },
        { val: 'Старший преподаватель', label: 'Старший преподаватель' },
        { val: 'Преподаватель', label: 'Преподаватель' },
      ]),
      selectField('Ученая степень', 'degree', [
        { val: '', label: '— Не указана —' },
        { val: 'Доктор наук', label: 'Доктор наук' },
        { val: 'Кандидат наук', label: 'Кандидат наук' },
        { val: 'PhD', label: 'PhD' },
        { val: 'Магистр', label: 'Магистр' },
      ]),
      inputField('Профиль степени', 'degree_profile'),
      selectField('Ученое звание', 'title', [
        { val: '', label: '— Нет —' },
        { val: 'Профессор', label: 'Профессор' },
        { val: 'Ассоциированный профессор', label: 'Ассоциированный профессор' },
        { val: 'Доцент', label: 'Доцент' },
      ]),
      selectField('Штатный статус', 'staff_status', [
        { val: 'штатный', label: 'Штатный' },
        { val: 'совместитель', label: 'Совместитель' },
        { val: 'почасовик', label: 'Почасовик' },
      ]),
      selectField('Штатная доля (ставка)', 'rate', [
        { val: 0.25, label: '0,25' },
        { val: 0.5, label: '0,50' },
        { val: 0.75, label: '0,75' },
        { val: 1.0, label: '1,00' },
        { val: 1.25, label: '1,25' },
        { val: 1.5, label: '1,50' },
      ]),
      selectField('Возложение / доп. ставка', 'extra_rate', [
        { val: 0, label: '0' },
        { val: 0.25, label: '0,25' },
        { val: 0.5, label: '0,50' },
      ]),
      selectField('Заведующий кафедрой (0,4 ставки)', 'is_head', [
        { val: 0, label: 'Нет' },
        { val: 1, label: 'Да (зав. кафедрой)' },
      ]),
      inputField('Административная должность', 'admin_position'),
      inputField('Снижение нагрузки (ч)', 'reduction_hours', 'number', { step: '1' }),
      inputField('Основание снижения', 'reduction_reason'),
      inputField('Образование и квалификация', 'education'),
      h(
        'div',
        { class: 'field' },
        h('label', null, 'Предметные области (через запятую)'),
        h('input', {
          class: 'input',
          value: (tc.profile_areas || []).join(', '),
          oninput: (e) => { tc.profile_areas = e.target.value.split(',').map((x) => x.trim()).filter(Boolean); },
        })
      ),
      inputField('Ограничения (дни, корпус, примечание)', 'restrictions_note'),
      inputField('Ручная норма (ч, необязательно)', 'norm_override', 'number', { step: '1', nullable: true }),
      inputField('Активен (1=да, 0=архив)', 'active', 'number')
    )
  );

  formEl.appendChild(
    h(
      'div',
      { class: 'form-grid', style: { marginTop: '14px', paddingTop: '14px', borderTop: '1px solid var(--rule)' } },
      checkGroup('Языки преподавания', 'languages', [
        { val: 'KZ', label: 'Казахский (KZ)' },
        { val: 'RU', label: 'Русский (RU)' },
        { val: 'EN', label: 'Английский (EN)' },
      ]),
      checkGroup('Уровни преподавания', 'levels', [
        { val: 'bachelor', label: 'Бакалавриат' },
        { val: 'master', label: 'Магистратура' },
        { val: 'doctoral', label: 'Докторантура' },
      ]),
      checkGroup('Допустимые виды занятий', 'allowed_kinds', [
        { val: 'lecture', label: 'Лекции' },
        { val: 'practice', label: 'Практика / семинары' },
        { val: 'lab', label: 'Лабораторные' },
        { val: 'other', label: 'Прочее (экз., дипл., СРСП)' },
      ]),
      checkGroup('Недоступен в семестре', 'unavailable_semesters', [
        { val: 1, label: 'I семестр' },
        { val: 2, label: 'II семестр' },
      ])
    )
  );

  formEl.onsubmit = async (e) => {
    e.preventDefault();
    try {
      if (isNew) {
        const res = await api.post('/api/teachers', tc);
        toast('Преподаватель добавлен', 'ok');
        location.hash = `#/teachers/${res.teacher.id}`;
      } else {
        await api.put(`/api/teachers/${tc.id}`, tc);
        toast('Профиль преподавателя сохранён', 'ok');
        location.hash = '#/teachers';
      }
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  updateNormBox();

  const head = h(
    'div',
    { class: 'page-head' },
    h('div', null, h('div', { class: 'small-caps' }, 'Карточка преподавателя'), h('h1', null, isNew ? 'Новый преподаватель' : tc.full_name)),
    h(
      'div',
      { class: 'page-actions' },
      h('button', { class: 'btn btn-secondary', type: 'button', onclick: () => { location.hash = '#/teachers'; } }, '← К списку'),
      !isNew && tc.active
        ? h(
            'button',
            {
              class: 'btn btn-secondary',
              type: 'button',
              onclick: async () => {
                await api.del(`/api/teachers/${tc.id}`);
                toast('Преподаватель переведён в архив', 'ok');
                location.hash = '#/teachers';
              },
            },
            'Деактивировать'
          )
        : null,
      h('button', { class: 'btn btn-primary', type: 'button', onclick: () => formEl.requestSubmit() }, 'Сохранить')
    )
  );

  return h('div', null, head, normPreview, formEl);
}
