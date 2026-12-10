import { statusLabel } from './i18n.js';

export function h(tag, attrs = null, ...children) {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class' || k === 'className') {
        el.className = v;
      } else if (k === 'style' && typeof v === 'object') {
        Object.assign(el.style, v);
      } else if (k.startsWith('on') && typeof v === 'function') {
        el.addEventListener(k.slice(2).toLowerCase(), v);
      } else if (k === 'html') {
        el.innerHTML = v;
      } else if (k === 'value' && ('value' in el)) {
        el.value = v;
      } else if (k === 'checked' && ('checked' in el)) {
        el.checked = Boolean(v);
      } else if (v === true) {
        el.setAttribute(k, '');
      } else {
        el.setAttribute(k, String(v));
      }
    }
  }
  const append = (ch) => {
    if (ch === null || ch === undefined || ch === false) return;
    if (Array.isArray(ch)) ch.forEach(append);
    else if (ch instanceof Node) el.appendChild(ch);
    else el.appendChild(document.createTextNode(String(ch)));
  };
  children.forEach(append);
  return el;
}

export function fmtHours(val) {
  const n = Number(val || 0);
  const fixed = Number.isInteger(n) ? String(n) : (Math.round(n * 100) / 100).toFixed(2);
  const [intPart, decPart] = fixed.split('.');
  const spaced = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, '\u00A0');
  return decPart ? `${spaced},${decPart}` : spaced;
}

export function fmtDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function stamp(status) {
  const clsMap = {
    approved: 'stamp-ok',
    agreed: 'stamp-info',
    submitted: 'stamp-info',
    returned: 'stamp-accent',
    conflicts: 'stamp-accent',
    allocating: 'stamp-warn',
    draft: 'stamp-muted',
    imported: 'stamp-muted',
    archived: 'stamp-muted',
  };
  return h('span', { class: `stamp ${clsMap[status] || 'stamp-muted'}` }, statusLabel(status));
}

export function loadRuler({ sem1 = 0, sem2 = 0, min = 0, norm = 680, max = 714, compact = false }) {
  const total = Number(sem1) + Number(sem2);
  const scaleMax = Math.max(Number(max || 0), total, Number(norm || 0), 1) * 1.1;
  const pct = (v) => Math.max(0, Math.min(100, (Number(v) / scaleMax) * 100));

  const s1Pct = pct(sem1);
  const s2NormalEnd = Math.min(total, max);
  const s2NormalPct = Math.max(0, pct(s2NormalEnd) - s1Pct);
  const overStart = Math.max(pct(max), s1Pct);
  const overPct = total > max ? Math.max(0, pct(total) - overStart) : 0;

  const track = h(
    'div',
    { class: 'ruler-track', title: `I сем: ${fmtHours(sem1)} ч · II сем: ${fmtHours(sem2)} ч · Норма: ${fmtHours(norm)} ч · Макс: ${fmtHours(max)} ч` },
    h('div', { class: 'ruler-sem1', style: { width: `${Math.min(s1Pct, pct(max))}%` } }),
    s2NormalPct > 0 ? h('div', { class: 'ruler-sem2', style: { left: `${s1Pct}%`, width: `${s2NormalPct}%` } }) : null,
    overPct > 0 ? h('div', { class: 'ruler-over', style: { left: `${overStart}%`, width: `${overPct}%` } }) : null,
    h('div', { class: 'ruler-tick', style: { left: `${pct(min)}%` }, title: `Мин: ${fmtHours(min)}` }),
    h('div', { class: 'ruler-tick norm', style: { left: `${pct(norm)}%` }, title: `Норма: ${fmtHours(norm)}` }),
    h('div', { class: 'ruler-tick max', style: { left: `${pct(max)}%` }, title: `Макс: ${fmtHours(max)}` })
  );

  if (compact) return h('div', { class: 'ruler' }, track);

  return h(
    'div',
    { class: 'ruler' },
    track,
    h(
      'div',
      { class: 'ruler-labels' },
      h('span', null, `${fmtHours(sem1)} + ${fmtHours(sem2)} = ${fmtHours(total)} ч`),
      h('span', null, `Н ${fmtHours(norm)} / Мкс ${fmtHours(max)}`)
    )
  );
}

export function toast(message, kind = 'info') {
  const root = document.getElementById('toast-root');
  if (!root) return;
  const el = h('div', { class: `toast-slip ${kind}` }, message);
  root.appendChild(el);
  setTimeout(() => {
    el.remove();
  }, 4200);
}

export function closeModal() {
  const root = document.getElementById('modal-root');
  if (root) root.innerHTML = '';
}

export function openModal({ title, body, actions = [] }) {
  const root = document.getElementById('modal-root');
  if (!root) return;
  root.innerHTML = '';

  const backdrop = h(
    'div',
    {
      class: 'modal-backdrop',
      onclick: (e) => {
        if (e.target === backdrop) closeModal();
      },
    },
    h(
      'div',
      { class: 'modal-box' },
      h(
        'div',
        { class: 'modal-head' },
        h('h3', null, title),
        h('button', { class: 'btn btn-secondary btn-sm', type: 'button', onclick: closeModal }, '×')
      ),
      h('div', { class: 'modal-body' }, body),
      actions.length
        ? h(
            'div',
            {
              style: {
                display: 'flex',
                justifyContent: 'flex-end',
                gap: '8px',
                marginTop: '16px',
                paddingTop: '12px',
                borderTop: '1px solid var(--rule)',
              },
            },
            actions
          )
        : null
    )
  );
  root.appendChild(backdrop);
}

export function svgLock(locked) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('width', '13');
  svg.setAttribute('height', '13');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.5');
  svg.innerHTML = locked
    ? '<rect x="3" y="7" width="10" height="7" rx="1"/><path d="M5 7V5a3 3 0 0 1 6 0v2"/>'
    : '<rect x="3" y="7" width="10" height="7" rx="1"/><path d="M5 7V5a3 3 0 0 1 5.5-1.5"/>';
  return svg;
}

export function svgCheck(ok) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('width', '26');
  svg.setAttribute('height', '26');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', ok ? 'var(--ok)' : 'var(--accent)');
  svg.setAttribute('stroke-width', '2.5');
  svg.innerHTML = ok
    ? '<path d="M4 12.5l5.5 5.5L20 6"/>'
    : '<path d="M6 6l12 12M18 6L6 18"/>';
  return svg;
}

export function renderTable({ columns, rows, totals = null, onRowClick = null, selectedKey = null, rowKey = null, emptyText = 'Нет данных' }) {
  if (!rows || rows.length === 0) {
    return h('div', { class: 'sheet-panel text-muted' }, emptyText);
  }
  const thead = h(
    'thead',
    null,
    h(
      'tr',
      null,
      columns.map((c) => h('th', { class: c.align === 'right' ? 'num' : '' }, c.label))
    )
  );
  const tbody = h(
    'tbody',
    null,
    rows.map((r, idx) => {
      const key = rowKey ? rowKey(r, idx) : idx;
      const isSel = selectedKey !== null && key === selectedKey;
      return h(
        'tr',
        {
          class: isSel ? 'selected' : '',
          style: onRowClick ? { cursor: 'pointer' } : null,
          onclick: onRowClick ? () => onRowClick(r, idx) : null,
        },
        columns.map((c) => {
          const raw = typeof c.render === 'function' ? c.render(r) : r[c.key];
          const text = raw instanceof Node ? raw : typeof raw === 'number' ? fmtHours(raw) : (raw ?? '');
          return h('td', { class: c.align === 'right' ? 'num' : '' }, text);
        })
      );
    })
  );
  let tfoot = null;
  if (totals && Object.keys(totals).length > 0) {
    tfoot = h(
      'tfoot',
      null,
      h(
        'tr',
        { class: 'total-row' },
        columns.map((c) => {
          const raw = totals[c.key] ?? '';
          const text = typeof raw === 'number' ? fmtHours(raw) : raw;
          return h('td', { class: c.align === 'right' ? 'num' : '' }, text);
        })
      )
    );
  }
  return h('div', { class: 'table-wrap' }, h('table', { class: 'ledger-table' }, thead, tbody, tfoot));
}
