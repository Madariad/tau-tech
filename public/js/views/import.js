import { api } from '../api.js';
import { t, tMap } from '../i18n.js';
import { h, fmtHours, fmtDate, toast, renderTable } from '../ui.js';

export async function renderImport(ctx) {
  let step = 1;
  let mode = 'load';
  let selectedFile = null;
  let selectedBuffer = null;
  let previewData = null;

  const container = h('div', null);

  async function runPreview(sheet = null, mapping = null) {
    if (!selectedBuffer || !selectedFile) return;
    const qs = new URLSearchParams({
      filename: selectedFile.name,
      mode,
      year: String(ctx.state.yearId || 1),
    });
    if (sheet) qs.set('sheet', sheet);
    if (mapping) qs.set('mapping', JSON.stringify(mapping));

    try {
      previewData = await api.upload(`/api/import/preview?${qs.toString()}`, selectedBuffer);
      step = previewData.format === 'template' ? 2 : 3;
      draw();
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  async function handleFile(file) {
    if (!file) return;
    selectedFile = file;
    selectedBuffer = await file.arrayBuffer();
    await runPreview();
  }

  async function draw() {
    container.innerHTML = '';
    const histRes = await api.get(`/api/imports?year=${ctx.state.yearId || 1}`);
    const history = histRes.imports || [];

    const head = h(
      'div',
      { class: 'page-head' },
      h('div', null, h('div', { class: 'small-caps' }, 'Модуль загрузки и верификации Excel'), h('h1', null, t('nav.import'))),
      h(
        'div',
        { class: 'page-actions' },
        h('a', { class: 'btn btn-secondary', href: '/api/import/template', download: 'shablon_nagruzka.xlsx' }, 'Скачать шаблон Excel')
      )
    );

    const stepStrip = h(
      'div',
      { class: 'step-strip' },
      [
        { n: 1, label: 'Файл' },
        { n: 2, label: 'Лист и сопоставление' },
        { n: 3, label: 'Проверка' },
        { n: 4, label: 'Загрузка' },
      ].map((s) =>
        h('div', { class: `step-item ${step === s.n ? 'active' : ''}` }, h('span', { class: 'step-circle' }, s.n), h('span', null, s.label))
      )
    );

    const fileInput = h('input', {
      type: 'file',
      accept: '.xlsx,.xls',
      style: { display: 'none' },
      onchange: (e) => handleFile(e.target.files?.[0]),
    });

    const dropZone = h(
      'div',
      {
        class: 'drop-zone',
        onclick: () => fileInput.click(),
        ondragover: (e) => { e.preventDefault(); dropZone.classList.add('drag'); },
        ondragleave: () => dropZone.classList.remove('drag'),
        ondrop: (e) => {
          e.preventDefault();
          dropZone.classList.remove('drag');
          handleFile(e.dataTransfer.files?.[0]);
        },
      },
      h('div', { style: { fontSize: '16px', fontWeight: 600, marginBottom: '4px' } }, selectedFile ? `Выбран файл: ${selectedFile.name}` : 'Перетащите XLSX-файл сюда или нажмите для выбора'),
      h('div', { class: 'small-caps' }, 'Исходный файл не изменяется. Поддерживаются форматы ведомости кафедры и шаблон системы.')
    );

    const modeSel = h(
      'select',
      {
        class: 'input',
        style: { width: 'auto' },
        value: mode,
        onchange: (e) => {
          mode = e.target.value;
          if (selectedBuffer) runPreview();
        },
      },
      h('option', { value: 'load', selected: mode === 'load' }, 'Общая нагрузка кафедры'),
      h('option', { value: 'teachers', selected: mode === 'teachers' }, 'Справочник ППС (Инд.нагрузка)'),
      h('option', { value: 'etalon', selected: mode === 'etalon' }, 'Эталонное распределение (с ФИО)')
    );

    const uploadPanel = h(
      'div',
      { class: 'sheet-panel' },
      h(
        'div',
        { class: 'filters-bar' },
        h('label', { class: 'small-caps' }, 'Тип импорта:'),
        modeSel,
        fileInput
      ),
      dropZone
    );

    let previewPanel = null;
    if (previewData) {
      const sheetSel = h(
        'select',
        {
          class: 'input',
          style: { width: 'auto' },
          onchange: (e) => runPreview(e.target.value),
        },
        (previewData.sheets || []).map((s) => h('option', { value: s, selected: s === previewData.sheet }, s))
      );

      let mappingBlock = null;
      if (previewData.format === 'template' && previewData.headers) {
        const localMap = { ...(previewData.mapping || {}) };
        mappingBlock = h(
          'div',
          { style: { marginTop: '14px', paddingTop: '14px', borderTop: '1px solid var(--rule)' } },
          h('div', { class: 'small-caps', style: { marginBottom: '8px' } }, 'Сопоставление столбцов шаблона'),
          h(
            'div',
            { class: 'form-grid' },
            (previewData.fields || []).slice(0, 18).map((f) =>
              h(
                'div',
                { class: 'field' },
                h('label', null, f.header),
                h(
                  'select',
                  {
                    class: 'input',
                    onchange: (e) => {
                      const val = Number(e.target.value);
                      if (val) localMap[f.key] = val;
                      else delete localMap[f.key];
                    },
                  },
                  h('option', { value: '' }, '— Не выбрано —'),
                  previewData.headers.map((hdr, idx) =>
                    h('option', { value: idx + 1, selected: Number(localMap[f.key]) === idx + 1 }, `${idx + 1}. ${hdr}`)
                  )
                )
              )
            )
          ),
          h(
            'button',
            {
              class: 'btn btn-secondary btn-sm',
              style: { marginTop: '10px' },
              onclick: () => runPreview(previewData.sheet, localMap),
            },
            'Перепроверить сопоставление'
          )
        );
      }

      const c = previewData.counts;
      const protoTable = renderTable({
        columns: [
          { key: 'row', label: 'Строка', align: 'right' },
          {
            key: 'severity',
            label: 'Уровень',
            render: (r) =>
              h('span', { class: `marker ${r.severity === 'error' ? 'marker-err' : r.severity === 'warning' ? 'marker-warn' : ''}` }, r.severity.toUpperCase()),
          },
          { key: 'code', label: 'Код' },
          { key: 'message', label: 'Сообщение' },
        ],
        rows: previewData.protocol || [],
        emptyText: 'Ошибок и замечаний при проверке не выявлено.',
      });

      const sampleTable = previewData.format === 'teachers'
        ? renderTable({
            columns: [
              { key: 'full_name', label: 'Ф.И.О.' },
              { key: 'position', label: 'Должность' },
              { key: 'staff_status', label: 'Статус' },
              { key: 'rate', label: 'Ставка', align: 'right' },
              { key: 'extra_rate', label: 'Возл.', align: 'right' },
            ],
            rows: previewData.sample || [],
          })
        : renderTable({
            columns: [
              { key: 'src_row', label: 'Стр.', align: 'right' },
              { key: 'semester', label: 'Сем.' },
              { key: 'level', label: 'Уровень', render: (r) => tMap('levels', r.level) },
              { key: 'lang', label: 'Яз.' },
              { key: 'discipline', label: 'Дисциплина' },
              { key: 'group_code', label: 'Группа' },
              { key: 'students', label: 'Студ.', align: 'right' },
              { key: 'h_lecture', label: 'Лек.', align: 'right' },
              { key: 'h_total', label: 'Итого', align: 'right' },
            ],
            rows: previewData.sample || [],
          });

      previewPanel = h(
        'div',
        { class: 'sheet-panel' },
        h(
          'div',
          { class: 'sheet-panel-title' },
          h('span', null, `Предпросмотр: лист «${previewData.sheet}» (${tMap('importFormats', previewData.format)})`),
          h('div', { class: 'filters-bar', style: { marginBottom: 0 } }, h('span', { class: 'small-caps' }, 'Лист:'), sheetSel)
        ),
        h(
          'div',
          { style: { display: 'flex', gap: '18px', flexWrap: 'wrap', marginBottom: '12px' } },
          h('span', null, `Строк: `, h('strong', { class: 'mono' }, c.total)),
          h('span', null, `Новых: `, h('strong', { class: 'mono text-ok' }, c.ok)),
          h('span', null, `Дублей в БД: `, h('strong', { class: 'mono' }, c.duplicatesInDb)),
          h('span', null, `Пропущено: `, h('strong', { class: 'mono' }, c.skipped)),
          h('span', null, `Предупр.: `, h('strong', { class: 'mono text-warn' }, c.warnings)),
          h('span', null, `Ошибок: `, h('strong', { class: 'mono text-accent' }, c.errors))
        ),
        mappingBlock,
        h('div', { class: 'small-caps', style: { margin: '12px 0 6px' } }, 'Первые 50 записей'),
        sampleTable,
        h('div', { class: 'small-caps', style: { margin: '16px 0 6px' } }, 'Протокол проверки'),
        protoTable,
        h(
          'div',
          { style: { marginTop: '16px', display: 'flex', justifyContent: 'flex-end', gap: '10px' } },
          h(
            'button',
            {
              class: 'btn btn-primary',
              disabled: c.errors > 0,
              onclick: async () => {
                try {
                  const res = await api.post('/api/import/commit', {
                    token: previewData.token,
                    year_id: ctx.state.yearId || 1,
                  });
                  step = 4;
                  toast(`Импорт выполнен: добавлено ${res.inserted ?? res.matched ?? 0}, дубликатов ${res.duplicates ?? 0}`, 'ok');
                  previewData = null;
                  await ctx.refreshContext();
                  draw();
                } catch (err) {
                  toast(err.message, 'error');
                }
              },
            },
            'Загрузить в базу данных'
          )
        )
      );
    }

    const historyPanel = h(
      'div',
      { class: 'sheet-panel' },
      h('div', { class: 'sheet-panel-title' }, h('span', null, 'История импортов')),
      renderTable({
        columns: [
          { key: 'created_at', label: 'Дата', render: (r) => fmtDate(r.created_at) },
          { key: 'file_name', label: 'Файл' },
          { key: 'sheet', label: 'Лист' },
          { key: 'format', label: 'Формат', render: (r) => tMap('importFormats', r.format) },
          { key: 'user_name', label: 'Пользователь', render: (r) => r.user_name || 'Система' },
          { key: 'rows_ok', label: 'Принято', align: 'right' },
          { key: 'rows_dup', label: 'Дубли', align: 'right' },
          { key: 'rows_skipped', label: 'Пропущ.', align: 'right' },
        ],
        rows: history,
        emptyText: 'Загрузок пока не было.',
      })
    );

    container.appendChild(head);
    container.appendChild(stepStrip);
    container.appendChild(uploadPanel);
    if (previewPanel) container.appendChild(previewPanel);
    container.appendChild(historyPanel);
  }

  await draw();
  return container;
}
