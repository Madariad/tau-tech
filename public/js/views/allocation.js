import { api } from '../api.js';
import { t, tCode } from '../i18n.js';
import { h, fmtHours, stamp, loadRuler, svgLock, toast, openModal, closeModal } from '../ui.js';

const KIND_LABELS = { lecture: 'Лекция', practice: 'Практ.', lab: 'Лаб.', other: 'Прочее' };
const SOURCE_SHORT = { auto: 'А', manual: 'Р', etalon: 'Э' };
const PART_LABELS = [
  { key: 'profile', label: 'Профиль и компетенции' },
  { key: 'education', label: 'Образование' },
  { key: 'degree', label: 'Степень / звание' },
  { key: 'experience', label: 'Опыт преподавания' },
  { key: 'norm', label: 'Норма и баланс' },
  { key: 'continuity', label: 'Преемственность' },
];

export async function renderAllocation(ctx) {
  const variant = ctx.variant;
  if (!variant) {
    return h('div', null, h('div', { class: 'page-head' }, h('h1', null, t('nav.allocation'))), h('div', { class: 'sheet-panel' }, 'Нет активного варианта.'));
  }

  const container = h('div', null);
  let filters = { semester: '', level: '', lang: '', filter: 'all', q: '' };
  let selectedUnitKey = ctx.query.get('unit') || null;
  let unitsData = [];
  let settingsData = null;
  const PAGE_SIZE = 80;
  let page = 1;
  let showAll = false;

  const canEdit =
    ['admin', 'head', 'planner'].includes(ctx.state.user.role) &&
    ['draft', 'imported', 'conflicts', 'returned'].includes(variant.status) &&
    variant.kind === 'working';
  const isHead = ['admin', 'head'].includes(ctx.state.user.role);

  async function loadUnits() {
    const qs = new URLSearchParams();
    if (filters.semester) qs.set('semester', filters.semester);
    if (filters.level) qs.set('level', filters.level);
    if (filters.lang) qs.set('lang', filters.lang);
    if (filters.filter !== 'all') qs.set('filter', filters.filter);
    if (filters.q) qs.set('q', filters.q);

    const [uRes, sRes] = await Promise.all([
      api.get(`/api/variants/${variant.id}/units?${qs.toString()}`),
      settingsData ? Promise.resolve({ settings: settingsData }) : api.get('/api/settings'),
    ]);
    unitsData = uRes.units || [];
    settingsData = sRes.settings;
    if (!selectedUnitKey || !unitsData.some((u) => u.unit_key === selectedUnitKey)) {
      selectedUnitKey = unitsData[0]?.unit_key || null;
    }
  }

  function openAssignModal(unit, cand) {
    const hasHardFails = !cand.ok;
    const needsComment = hasHardFails || (cand.warns && cand.warns.length > 0);
    const commentInp = h('textarea', {
      class: 'input',
      rows: 3,
      placeholder: needsComment ? 'Обязательное обоснование назначения...' : 'Комментарий (необязательно)...',
    });

    const msgList = [];
    for (const f of cand.fails || []) msgList.push(h('div', { class: 'text-accent' }, `− ${tCode(f.code, f.params)}`));
    for (const w of cand.warns || []) msgList.push(h('div', { class: 'text-warn' }, `! ${tCode(w.code, w.params)}`));

    openModal({
      title: `Назначение: ${cand.full_name}`,
      body: h(
        'div',
        null,
        h('p', { style: { marginTop: 0 } }, `${unit.discipline_name} (${unit.group_code || 'без группы'}, ${unit.hours} ч)`),
        msgList.length ? h('div', { style: { marginBottom: '12px', padding: '8px', border: '1px solid var(--rule)' } }, msgList) : null,
        hasHardFails && !isHead
          ? h('div', { class: 'text-accent', style: { marginBottom: '10px' } }, 'При нарушении обязательных ограничений назначение может выполнить только заведующий кафедрой.')
          : null,
        h('div', { class: 'field' }, h('label', null, needsComment ? 'Обоснование (обязательно)' : 'Комментарий'), commentInp)
      ),
      actions: [
        h('button', { class: 'btn btn-secondary', type: 'button', onclick: closeModal }, 'Отмена'),
        h(
          'button',
          {
            class: 'btn btn-primary',
            type: 'button',
            disabled: hasHardFails && !isHead,
            onclick: async () => {
              if (needsComment && !commentInp.value.trim()) {
                toast('Необходимо указать комментарий для подтверждения', 'error');
                return;
              }
              try {
                const res = await api.post(`/api/variants/${variant.id}/assign`, {
                  unit_key: unit.unit_key,
                  teacher_id: cand.teacher_id,
                  comment: commentInp.value.trim(),
                  expected_updated_at: unit.updated_at,
                });
                closeModal();
                toast(res.pending ? 'Предложение передано на утверждение заведующему кафедрой' : 'Назначение сохранено', 'ok');
                await loadUnits();
                await draw();
              } catch (err) {
                toast(err.message, 'error');
              }
            },
          },
          ctx.state.user.role === 'planner' ? 'Направить на утверждение' : 'Подтвердить назначение'
        ),
      ],
    });
  }

  async function renderDossier(dossierEl) {
    dossierEl.innerHTML = '';
    if (!selectedUnitKey) {
      dossierEl.appendChild(h('div', { class: 'text-muted' }, 'Выберите единицу нагрузки в левой ведомости.'));
      return;
    }
    const res = await api.get(`/api/variants/${variant.id}/units/${encodeURIComponent(selectedUnitKey)}/candidates`);
    const { unit, candidates } = res;
    const curCand = unit.teacher_id ? candidates.find((c) => c.teacher_id === unit.teacher_id) : null;
    const expl = unit.explanation || {};

    dossierEl.appendChild(
      h(
        'div',
        { style: { borderBottom: '2px solid var(--rule-strong)', paddingBottom: '10px', marginBottom: '12px' } },
        h('div', { class: 'small-caps' }, `Досье назначения · ${unit.unit_key}`),
        h('h3', { style: { fontSize: '18px', marginTop: '4px' } }, unit.discipline_name),
        h(
          'div',
          { style: { display: 'flex', gap: '12px', flexWrap: 'wrap', marginTop: '6px', fontSize: '12px' } },
          h('span', null, `${unit.semester} сем. · ${unit.lang} · ${t(`levels.${unit.level}`)}`),
          h('span', null, `Группа: `, h('strong', null, unit.group_code || '—'), ` (${unit.students} чел.)`),
          h('span', { class: 'mono' }, `${KIND_LABELS[unit.kind] || unit.kind}: ${fmtHours(unit.hours)} ч`)
        )
      )
    );

    if (unit.pending_change) {
      dossierEl.appendChild(
        h(
          'div',
          { style: { border: '1px solid var(--warn)', padding: '8px 10px', marginBottom: '12px', fontSize: '12px' } },
          h('strong', { class: 'text-warn' }, 'Ожидает утверждения зав. кафедрой: '),
          unit.pending_change.teacher_name || 'Снятие назначения',
          unit.pending_change.comment ? ` («${unit.pending_change.comment}»)` : ''
        )
      );
    }

    // Current owner + unassign button
    dossierEl.appendChild(
      h(
        'div',
        { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' } },
        h('div', null, h('div', { class: 'small-caps' }, 'Текущее назначение'), h('strong', null, curCand ? curCand.full_name : '— не распределено')),
        canEdit && unit.teacher_id
          ? h(
              'button',
              {
                class: 'btn btn-secondary btn-sm',
                onclick: async () => {
                  const resUn = await api.post(`/api/variants/${variant.id}/assign`, {
                    unit_key: unit.unit_key,
                    teacher_id: null,
                    comment: 'Снято вручную',
                    expected_updated_at: unit.updated_at,
                  });
                  toast(resUn.pending ? 'Снятие отправлено на утверждение' : 'Назначение снято', 'ok');
                  await loadUnits();
                  await draw();
                },
              },
              'Снять'
            )
          : null
      )
    );

    // Explanation reasons
    const reasons = expl.reasons || [];
    const reasonsSummary = expl.reasonsSummary || [];
    if (reasons.length > 0 || reasonsSummary.length > 0) {
      dossierEl.appendChild(h('div', { class: 'small-caps' }, unit.teacher_id ? 'Обоснование выбора' : 'Почему не распределено'));
      const ul = h('ul', { class: 'reason-list' });
      for (const r of reasons) {
        ul.appendChild(
          h(
            'li',
            null,
            h('span', { class: `reason-sign ${r.isWarn ? 'text-warn' : 'text-ok'}` }, r.isWarn ? '!' : '+'),
            h('span', null, tCode(r.code, r.params))
          )
        );
      }
      for (const rs of reasonsSummary) {
        ul.appendChild(
          h(
            'li',
            null,
            h('span', { class: 'reason-sign text-accent' }, '−'),
            h('span', null, `${tCode(rs.code, {})} — ${rs.count} преп.${rs.examples?.length ? ` (${rs.examples.join(', ')})` : ''}`)
          )
        );
      }
      dossierEl.appendChild(ul);
    }

    // Score breakdown bars
    if (expl.parts && settingsData?.weights) {
      const w = settingsData.weights;
      const wSum = Object.values(w).reduce((a, b) => a + Number(b || 0), 0) || 100;
      dossierEl.appendChild(h('div', { class: 'small-caps', style: { marginBottom: '6px' } }, `Интегральная оценка S = ${unit.score ?? '—'}`));
      for (const p of PART_LABELS) {
        const val = Number(expl.parts[p.key] || 0);
        const wPct = Math.round((Number(w[p.key] || 0) / wSum) * 100);
        dossierEl.appendChild(
          h(
            'div',
            { class: 'score-bar-row' },
            h('span', null, `${p.label} (${wPct}%)`),
            h('div', { class: 'score-bar-track' }, h('div', { class: 'score-bar-fill', style: { width: `${Math.round(val * 100)}%` } })),
            h('span', { class: 'mono num' }, val.toFixed(2))
          )
        );
      }
    }

    // Candidate list
    dossierEl.appendChild(h('div', { class: 'small-caps', style: { margin: '14px 0 6px', paddingTop: '10px', borderTop: '1px solid var(--rule)' } }, `Все кандидаты ППС (${candidates.length})`));

    const candList = h(
      'div',
      null,
      candidates.map((c) => {
        const failText = c.fails.map((f) => tCode(f.code, f.params)).join('; ');
        const warnText = c.warns.map((w) => tCode(w.code, w.params)).join('; ');
        return h(
          'div',
          {
            style: {
              padding: '8px 0',
              borderBottom: '1px solid var(--rule)',
              opacity: c.ok ? 1 : 0.62,
            },
          },
          h(
            'div',
            { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' } },
            h(
              'div',
              null,
              h('strong', null, c.full_name),
              c.is_current ? h('span', { class: 'marker marker-ok', style: { marginLeft: '6px' } }, 'Текущий') : null,
              h('div', { class: 'small-caps' }, `${c.position}${c.degree ? ` · ${c.degree}` : ''}`)
            ),
            h(
              'div',
              { style: { display: 'flex', alignItems: 'center', gap: '8px' } },
              h('span', { class: 'mono', style: { fontSize: '12px' } }, `S=${c.score.toFixed(2)}`),
              canEdit && !c.is_current
                ? h('button', { class: 'btn btn-secondary btn-sm', onclick: () => openAssignModal(unit, c) }, 'Назначить')
                : null
            )
          ),
          h('div', { style: { marginTop: '5px' } }, loadRuler({ sem1: c.load.sem1, sem2: c.load.sem2, min: c.normInfo.min, norm: c.normInfo.norm, max: c.normInfo.max })),
          c.ok
            ? h('div', { style: { fontSize: '11px', marginTop: '3px' }, class: warnText ? 'text-warn' : 'text-ok' }, warnText ? `Предупреждение: ${warnText}` : 'Допустим по всем ограничениям')
            : h('div', { style: { fontSize: '11px', marginTop: '3px' }, class: 'text-accent' }, `Ограничение: ${failText}`)
        );
      })
    );
    dossierEl.appendChild(candList);
  }

  async function draw() {
    container.innerHTML = '';

    const head = h(
      'div',
      { class: 'page-head' },
      h('div', null, h('div', { class: 'small-caps' }, `${variant.name} · v${variant.version}`), h('h1', null, t('nav.allocation'))),
      h(
        'div',
        { class: 'page-actions' },
        stamp(variant.status),
        canEdit
          ? h(
              'button',
              {
                class: 'btn btn-primary',
                onclick: async () => {
                  try {
                    const res = await api.post(`/api/variants/${variant.id}/allocate`, { onlyUnlocked: true });
                    toast(`Распределение завершено: ${res.protocol.pctAssigned}% часов (${res.protocol.ms} мс)`, 'ok');
                    await ctx.refreshContext();
                    await loadUnits();
                    await draw();
                  } catch (err) {
                    toast(err.message, 'error');
                  }
                },
              },
              'Запустить распределение'
            )
          : null,
        canEdit && isHead
          ? h(
              'button',
              {
                class: 'btn btn-secondary',
                onclick: async () => {
                  try {
                    await api.post(`/api/variants/${variant.id}/undo`);
                    toast('Последнее ручное изменение отменено', 'ok');
                    await loadUnits();
                    await draw();
                  } catch (err) {
                    toast(err.message, 'error');
                  }
                },
              },
              'Отменить изменение'
            )
          : null
      )
    );

    const filterBar = h(
      'div',
      { class: 'filters-bar' },
      h(
        'select',
        {
          class: 'input',
          value: filters.semester,
          onchange: async (e) => { filters.semester = e.target.value; page = 1; await loadUnits(); draw(); },
        },
        h('option', { value: '', selected: filters.semester === '' }, 'Все семестры'),
        h('option', { value: '1', selected: filters.semester === '1' }, 'I семестр'),
        h('option', { value: '2', selected: filters.semester === '2' }, 'II семестр')
      ),
      h(
        'select',
        {
          class: 'input',
          value: filters.level,
          onchange: async (e) => { filters.level = e.target.value; page = 1; await loadUnits(); draw(); },
        },
        h('option', { value: '', selected: filters.level === '' }, 'Все уровни'),
        h('option', { value: 'bachelor', selected: filters.level === 'bachelor' }, 'Бакалавриат'),
        h('option', { value: 'master', selected: filters.level === 'master' }, 'Магистратура'),
        h('option', { value: 'doctoral', selected: filters.level === 'doctoral' }, 'Докторантура')
      ),
      h(
        'select',
        {
          class: 'input',
          value: filters.lang,
          onchange: async (e) => { filters.lang = e.target.value; page = 1; await loadUnits(); draw(); },
        },
        h('option', { value: '', selected: filters.lang === '' }, 'Все языки'),
        h('option', { value: 'KZ', selected: filters.lang === 'KZ' }, 'KZ'),
        h('option', { value: 'RU', selected: filters.lang === 'RU' }, 'RU')
      ),
      h(
        'select',
        {
          class: 'input',
          value: filters.filter,
          onchange: async (e) => { filters.filter = e.target.value; page = 1; await loadUnits(); draw(); },
        },
        h('option', { value: 'all', selected: filters.filter === 'all' }, 'Все позиции'),
        h('option', { value: 'unassigned', selected: filters.filter === 'unassigned' }, 'Нераспределённые'),
        h('option', { value: 'locked', selected: filters.filter === 'locked' }, 'Закреплённые'),
        h('option', { value: 'warnings', selected: filters.filter === 'warnings' }, 'С предупреждениями'),
        h('option', { value: 'pending', selected: filters.filter === 'pending' }, 'Ожидают утверждения')
      ),
      h('input', {
        class: 'input',
        type: 'search',
        placeholder: 'Дисциплина, группа, преподаватель...',
        value: filters.q,
        style: { minWidth: '250px', flex: '1 1 240px', maxWidth: '340px' },
        onchange: async (e) => { filters.q = e.target.value; page = 1; await loadUnits(); draw(); },
      }),
      h('span', { class: 'small-caps' }, `Показано: ${unitsData.length}`)
    );

    const dossierEl = h('div', { class: 'dossier-pane' });

    const totalCount = unitsData.length;
    const totalPages = showAll ? 1 : Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
    if (page > totalPages) page = totalPages;
    const startIdx = showAll || totalCount === 0 ? (totalCount ? 1 : 0) : (page - 1) * PAGE_SIZE + 1;
    const endIdx = showAll ? totalCount : Math.min(totalCount, page * PAGE_SIZE);
    const visibleUnits = showAll ? unitsData : unitsData.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

    if (visibleUnits.length > 0 && !visibleUnits.some((u) => u.unit_key === selectedUnitKey)) {
      selectedUnitKey = visibleUnits[0].unit_key;
    }

    // Group units by discipline
    const tbody = h('tbody', null);
    let lastDisc = null;
    for (const u of visibleUnits) {
      if (u.discipline_name !== lastDisc) {
        lastDisc = u.discipline_name;
        tbody.appendChild(h('tr', { class: 'group-row' }, h('td', { colspan: 6 }, u.discipline_name)));
      }
      const tr = h(
        'tr',
        {
          class: u.unit_key === selectedUnitKey ? 'selected' : '',
          style: { cursor: 'pointer' },
          onclick: () => {
            selectedUnitKey = u.unit_key;
            tbody.querySelectorAll('tr.selected').forEach((el) => el.classList.remove('selected'));
            tr.classList.add('selected');
            renderDossier(dossierEl);
          },
        },
        h('td', { style: { whiteSpace: 'nowrap' } }, h('span', null, u.group_code || '—'), u.is_section ? h('span', { class: 'marker', style: { marginLeft: '6px' } }, `${u.students} ч.`) : null),
        h('td', { class: 'mono' }, `${u.semester}/${u.lang}`),
        h('td', null, KIND_LABELS[u.kind] || u.kind),
        h('td', { class: 'num' }, fmtHours(u.hours)),
        h(
          'td',
          null,
          u.teacher_name
            ? h('span', null, u.teacher_name)
            : h('span', { class: 'text-accent' }, '— не распределено'),
          u.pending_change ? h('div', { class: 'small-caps text-warn' }, `ожидает: ${unitShortName(u.pending_change.teacher_name)}`) : null
        ),
        h(
          'td',
          { style: { whiteSpace: 'nowrap' } },
          canEdit
            ? h(
                'button',
                {
                  class: 'btn btn-secondary btn-sm',
                  title: u.locked ? 'Разблокировать' : 'Закрепить',
                  style: { padding: '2px 6px', marginRight: '4px', color: u.locked ? 'var(--accent)' : 'var(--muted)' },
                  onclick: async (e) => {
                    e.stopPropagation();
                    await api.post(`/api/variants/${variant.id}/lock`, { unit_key: u.unit_key, locked: !u.locked });
                    await loadUnits();
                    draw();
                  },
                },
                svgLock(u.locked)
              )
            : (u.locked ? svgLock(true) : null),
          h('span', { class: 'marker' }, SOURCE_SHORT[u.source] || 'А')
        )
      );
      tbody.appendChild(tr);
    }

    const ledgerPane = h(
      'div',
      { class: 'table-wrap', style: { maxHeight: 'calc(100vh - 210px)' } },
      h(
        'table',
        { class: 'ledger-table' },
        h(
          'thead',
          null,
          h('tr', null, h('th', null, 'Группа'), h('th', null, 'С/Я'), h('th', null, 'Вид'), h('th', { class: 'num' }, 'Часы'), h('th', null, 'Преподаватель'), h('th', null, 'Замок'))
        ),
        tbody
      )
    );

    const pagerBar = totalCount > PAGE_SIZE
      ? h(
          'div',
          {
            style: {
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '8px',
              marginTop: '8px',
              padding: '6px 10px',
              background: 'var(--sheet)',
              border: '1px solid var(--rule)',
            },
          },
          h('span', { class: 'small-caps' }, `Лист ${page} / ${totalPages} · строки ${startIdx}–${endIdx} из ${totalCount}`),
          h(
            'div',
            { style: { display: 'flex', gap: '6px', alignItems: 'center' } },
            !showAll
              ? h('button', { class: 'btn btn-secondary btn-sm', disabled: page <= 1, onclick: () => { page -= 1; draw(); } }, '« Пред.')
              : null,
            !showAll
              ? h('button', { class: 'btn btn-secondary btn-sm', disabled: page >= totalPages, onclick: () => { page += 1; draw(); } }, 'След. »')
              : null,
            h('button', { class: 'btn btn-secondary btn-sm', onclick: () => { showAll = !showAll; page = 1; draw(); } }, showAll ? `По листам (${PAGE_SIZE})` : 'Показать все')
          )
        )
      : null;

    const ledgerCol = h('div', { style: { minWidth: 0 } }, ledgerPane, pagerBar);
    const split = h('div', { class: 'alloc-split' }, ledgerCol, dossierEl);
    container.appendChild(head);
    container.appendChild(filterBar);
    container.appendChild(split);

    await renderDossier(dossierEl);
  }

  function unitShortName(n) {
    return n || 'снятие';
  }

  await loadUnits();
  await draw();
  return container;
}
