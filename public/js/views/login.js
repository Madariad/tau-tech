import { api } from '../api.js';
import { t, getLang, setLang } from '../i18n.js';
import { h, toast } from '../ui.js';

const DEMO_ACCOUNTS = [
  { login: 'zav', pass: 'zav123', role: 'Заведующий кафедрой' },
  { login: 'otv', pass: 'otv123', role: 'Ответственный по кафедре' },
  { login: 'dekanat', pass: 'dek123', role: 'Деканат' },
  { login: 'admin', pass: 'admin123', role: 'Администратор ИС' },
  { login: 'tokesheva', pass: 'teach123', role: 'Преподаватель (Токешева К.Н.)' },
  { login: 'observer', pass: 'obs123', role: 'Наблюдатель' },
];

export function renderLogin({ onSuccess }) {
  const loginInput = h('input', { class: 'input', type: 'text', name: 'login', required: true, autocomplete: 'username' });
  const passInput = h('input', { class: 'input', type: 'password', name: 'password', required: true, autocomplete: 'current-password' });
  const errBox = h('div', { class: 'text-accent', style: { minHeight: '20px', fontSize: '13px', marginBottom: '8px' } });

  const form = h(
    'form',
    {
      onsubmit: async (e) => {
        e.preventDefault();
        errBox.textContent = '';
        try {
          const res = await api.post('/api/login', {
            login: loginInput.value.trim(),
            password: passInput.value,
          });
          onSuccess(res.user);
        } catch (err) {
          errBox.textContent = err.message;
          toast(err.message, 'error');
        }
      },
    },
    h('div', { class: 'field', style: { marginBottom: '12px' } }, h('label', null, t('loginUser')), loginInput),
    h('div', { class: 'field', style: { marginBottom: '12px' } }, h('label', null, t('loginPass')), passInput),
    errBox,
    h('button', { class: 'btn btn-primary', type: 'submit', style: { width: '100%' } }, t('loginBtn'))
  );

  const demoRows = DEMO_ACCOUNTS.map((acc) =>
    h(
      'tr',
      {
        style: { cursor: 'pointer' },
        title: 'Нажмите для подстановки логина и пароля',
        onclick: () => {
          loginInput.value = acc.login;
          passInput.value = acc.pass;
        },
      },
      h('td', { class: 'mono' }, acc.login),
      h('td', { class: 'mono' }, acc.pass),
      h('td', null, acc.role)
    )
  );

  const curLang = getLang();
  return h(
    'div',
    { class: 'login-wrap' },
    h(
      'div',
      { class: 'login-sheet' },
      h('div', { class: 'form-code' }, 'ФОРМА АН-1'),
      h('div', { class: 'small-caps', style: { marginBottom: '6px' } }, t('dept')),
      h('h1', { style: { fontSize: '24px', marginBottom: '6px' } }, t('brand')),
      h('p', { class: 'text-muted', style: { marginTop: 0, marginBottom: '18px', borderBottom: '2px solid var(--rule-strong)', paddingBottom: '12px' } }, t('loginSubtitle')),
      form,
      h(
        'div',
        { style: { marginTop: '22px', paddingTop: '14px', borderTop: '1px solid var(--rule)' } },
        h(
          'div',
          { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' } },
          h('span', { class: 'small-caps' }, t('demoTitle')),
          h(
            'div',
            { class: 'lang-switch' },
            h('button', { type: 'button', class: curLang === 'ru' ? 'active' : '', onclick: () => { setLang('ru'); location.reload(); } }, 'RU'),
            h('button', { type: 'button', class: curLang === 'kk' ? 'active' : '', onclick: () => { setLang('kk'); location.reload(); } }, 'ҚАЗ')
          )
        ),
        h(
          'table',
          { class: 'ledger-table', style: { fontSize: '12px' } },
          h('thead', null, h('tr', null, h('th', null, 'Логин'), h('th', null, 'Пароль'), h('th', null, 'Роль'))),
          h('tbody', null, demoRows)
        )
      )
    )
  );
}
