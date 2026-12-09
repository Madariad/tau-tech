import { api, setUnauthorizedHandler } from './api.js';
import { t, getLang, setLang, roleLabel } from './i18n.js';
import { h, toast } from './ui.js';

import { renderLogin } from './views/login.js';
import { renderDashboard } from './views/dashboard.js';
import { renderImport } from './views/import.js';
import { renderTeachers } from './views/teachers.js';
import { renderTeacherEdit } from './views/teacherEdit.js';
import { renderMatrix } from './views/matrix.js';
import { renderAllocation } from './views/allocation.js';
import { renderControls } from './views/controls.js';
import { renderReports } from './views/reports.js';
import { renderApproval } from './views/approval.js';
import { renderJournal } from './views/journal.js';
import { renderSettings } from './views/settings.js';
import { renderMy } from './views/my.js';

const NAV_ITEMS = [
  { id: 'dashboard', num: '01', hash: '#/dashboard', roles: ['admin', 'head', 'planner', 'dean', 'observer'] },
  { id: 'import', num: '02', hash: '#/import', roles: ['admin', 'head', 'planner'] },
  { id: 'teachers', num: '03', hash: '#/teachers', roles: ['admin', 'head', 'planner'] },
  { id: 'matrix', num: '04', hash: '#/matrix', roles: ['admin', 'head', 'planner'] },
  { id: 'allocation', num: '05', hash: '#/allocation', roles: ['admin', 'head', 'planner', 'dean', 'observer'] },
  { id: 'controls', num: '06', hash: '#/controls', roles: ['admin', 'head', 'planner', 'dean'] },
  { id: 'reports', num: '07', hash: '#/reports', roles: ['admin', 'head', 'planner', 'dean', 'observer'] },
  { id: 'approval', num: '08', hash: '#/approval', roles: ['admin', 'head', 'planner', 'dean'] },
  { id: 'journal', num: '09', hash: '#/journal', roles: ['admin', 'head', 'planner', 'dean'] },
  { id: 'settings', num: '10', hash: '#/settings', roles: ['admin'] },
  { id: 'my', num: '01', hash: '#/my', roles: ['teacher'] },
];

export const state = {
  user: null,
  years: [],
  yearId: Number(localStorage.getItem('ais_year') || 0) || null,
  variants: [],
  variantId: Number(localStorage.getItem('ais_variant') || 0) || null,
  currentRoute: 'dashboard',
};

export function getActiveVariant() {
  return state.variants.find((v) => v.id === state.variantId) || state.variants[0] || null;
}

export async function refreshContext() {
  const yrRes = await api.get('/api/years');
  state.years = yrRes.years || [];
  if (!state.yearId || !state.years.some((y) => y.id === state.yearId)) {
    state.yearId = state.years[0]?.id || null;
  }
  if (state.yearId) {
    localStorage.setItem('ais_year', String(state.yearId));
    const vRes = await api.get(`/api/variants?year=${state.yearId}`);
    state.variants = vRes.variants || [];
    if (!state.variantId || !state.variants.some((v) => v.id === state.variantId)) {
      const working = state.variants.find((v) => v.kind === 'working') || state.variants[0];
      state.variantId = working?.id || null;
    }
    if (state.variantId) localStorage.setItem('ais_variant', String(state.variantId));
  } else {
    state.variants = [];
    state.variantId = null;
  }
}

function parseHash() {
  const raw = location.hash || '';
  const cleaned = raw.replace(/^#\/?/, '');
  const [pathPart, queryPart] = cleaned.split('?');
  const segs = (pathPart || '').split('/').filter(Boolean);
  const query = new URLSearchParams(queryPart || '');
  return { segs, query, page: segs[0] || '' };
}

function defaultHashForRole(role) {
  return role === 'teacher' ? '#/my' : '#/dashboard';
}

async function renderApp() {
  const root = document.getElementById('app');
  if (!state.user) {
    root.innerHTML = '';
    root.appendChild(
      renderLogin({
        onSuccess: async (user) => {
          state.user = user;
          await refreshContext();
          location.hash = defaultHashForRole(user.role);
          renderApp();
        },
      })
    );
    return;
  }

  const parsed = parseHash();
  let page = parsed.page;
  const allowedNav = NAV_ITEMS.filter((n) => n.roles.includes(state.user.role));

  if (!page || !allowedNav.some((n) => n.id === page)) {
    if (page === 'teachers' && parsed.segs[1] && allowedNav.some((n) => n.id === 'teachers')) {
      page = 'teachers';
    } else {
      page = allowedNav[0]?.id || 'dashboard';
      if (location.hash !== `#/${page}`) {
        location.hash = `#/${page}`;
        return;
      }
    }
  }
  state.currentRoute = page;

  const yearSelect = h(
    'select',
    {
      'aria-label': 'Учебный год',
      onchange: async (e) => {
        state.yearId = Number(e.target.value);
        state.variantId = null;
        await refreshContext();
        renderApp();
      },
    },
    state.years.map((y) => h('option', { value: y.id, selected: y.id === state.yearId }, y.title))
  );

  const variantSelect = h(
    'select',
    {
      'aria-label': 'Вариант',
      onchange: (e) => {
        state.variantId = Number(e.target.value);
        localStorage.setItem('ais_variant', String(state.variantId));
        renderApp();
      },
    },
    state.variants.map((v) =>
      h('option', { value: v.id, selected: v.id === state.variantId }, `${v.name} · v${v.version}`)
    )
  );

  const curLang = getLang();
  const masthead = h(
    'header',
    { class: 'masthead' },
    h(
      'div',
      { class: 'masthead-left' },
      h('div', { class: 'brand-title' }, t('brand')),
      h('div', { class: 'small-caps' }, t('dept'))
    ),
    h(
      'div',
      { class: 'masthead-center' },
      yearSelect,
      h('span', { class: 'text-muted' }, '·'),
      variantSelect
    ),
    h(
      'div',
      { class: 'masthead-right' },
      h(
        'div',
        { class: 'user-badge' },
        h('div', { class: 'user-name' }, state.user.name),
        h('div', { class: 'small-caps' }, roleLabel(state.user.role))
      ),
      h(
        'div',
        { class: 'lang-switch' },
        h(
          'button',
          {
            type: 'button',
            class: curLang === 'ru' ? 'active' : '',
            onclick: async () => {
              setLang('ru');
              try { await api.put('/api/me/lang', { lang: 'ru' }); } catch (_) {}
              renderApp();
            },
          },
          'RU'
        ),
        h(
          'button',
          {
            type: 'button',
            class: curLang === 'kk' ? 'active' : '',
            onclick: async () => {
              setLang('kk');
              try { await api.put('/api/me/lang', { lang: 'kk' }); } catch (_) {}
              renderApp();
            },
          },
          'ҚАЗ'
        )
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-secondary btn-sm',
          onclick: async () => {
            try { await api.post('/api/logout'); } catch (_) {}
            state.user = null;
            location.hash = '#/login';
            renderApp();
          },
        },
        t('logout')
      )
    )
  );

  const rail = h(
    'nav',
    { class: 'rail' },
    allowedNav.map((item) =>
      h(
        'div',
        {
          class: `rail-item ${page === item.id ? 'active' : ''}`,
          onclick: () => {
            location.hash = item.hash;
          },
        },
        h('span', { class: 'rail-num' }, item.num),
        h('span', { class: 'rail-label' }, t(`nav.${item.id}`))
      )
    )
  );

  const workspace = h('main', { class: 'workspace' }, h('div', { class: 'text-muted' }, 'Загрузка...'));
  const shell = h('div', { class: 'shell' }, rail, workspace);

  root.innerHTML = '';
  root.appendChild(masthead);
  root.appendChild(shell);

  const ctx = {
    state,
    variant: getActiveVariant(),
    query: parsed.query,
    segs: parsed.segs,
    rerender: () => renderApp(),
    refreshContext,
  };

  try {
    workspace.innerHTML = '';
    let content;
    if (page === 'dashboard') content = await renderDashboard(ctx);
    else if (page === 'import') content = await renderImport(ctx);
    else if (page === 'teachers' && parsed.segs[1]) content = await renderTeacherEdit(ctx, parsed.segs[1]);
    else if (page === 'teachers') content = await renderTeachers(ctx);
    else if (page === 'matrix') content = await renderMatrix(ctx);
    else if (page === 'allocation') content = await renderAllocation(ctx);
    else if (page === 'controls') content = await renderControls(ctx);
    else if (page === 'reports') content = await renderReports(ctx);
    else if (page === 'approval') content = await renderApproval(ctx);
    else if (page === 'journal') content = await renderJournal(ctx);
    else if (page === 'settings') content = await renderSettings(ctx);
    else if (page === 'my') content = await renderMy(ctx);
    if (content) workspace.appendChild(content);
  } catch (err) {
    toast(err.message || 'Ошибка загрузки страницы', 'error');
    workspace.innerHTML = '';
    workspace.appendChild(h('div', { class: 'sheet-panel text-accent' }, err.message || 'Ошибка'));
  }
}

setUnauthorizedHandler(() => {
  state.user = null;
  renderApp();
});

window.addEventListener('hashchange', () => {
  renderApp();
});

async function boot() {
  try {
    const me = await api.get('/api/me', { skipAuthRedirect: true });
    state.user = me.user;
    if (me.user?.lang && !localStorage.getItem('ais_lang')) {
      setLang(me.user.lang);
    }
    await refreshContext();
  } catch (_) {
    state.user = null;
  }
  renderApp();
}

boot();
