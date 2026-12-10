const DICT = {
  ru: {
    brand: 'АИС · Академическая нагрузка',
    dept: 'Кафедра информационных технологий · Университет «Тұран-Астана»',
    logout: 'Выход',
    loginTitle: 'Вход в систему ведомостей',
    loginSubtitle: 'Автоматизированная информационная система распределения академической нагрузки кафедры',
    loginBtn: 'Войти в систему',
    loginUser: 'Логин',
    loginPass: 'Пароль',
    demoTitle: 'Демо-доступ к ролям',
    nav: {
      dashboard: 'Сводка',
      import: 'Импорт',
      teachers: 'Преподаватели',
      matrix: 'Матрица компетенций',
      allocation: 'Распределение',
      controls: 'Контроль',
      reports: 'Отчёты',
      approval: 'Согласование',
      journal: 'Журнал',
      settings: 'Настройки',
      my: 'Моя нагрузка',
    },
    roles: {
      admin: 'Администратор',
      head: 'Зав. кафедрой',
      planner: 'Ответственный',
      dean: 'Деканат',
      teacher: 'Преподаватель',
      observer: 'Наблюдатель',
    },
    statuses: {
      draft: 'Черновик',
      imported: 'Данные импортированы',
      allocating: 'Выполняется распределение',
      conflicts: 'Устранение конфликтов',
      submitted: 'Передано на согласование',
      returned: 'Возвращено на доработку',
      agreed: 'Согласовано',
      approved: 'Утверждено',
      archived: 'Архивная версия',
    },
    levels: {
      bachelor: 'Бакалавриат',
      master: 'Магистратура',
      doctoral: 'Докторантура',
    },
    kinds: {
      lecture: 'Лекция',
      practice: 'Практика',
      lab: 'Лабораторная',
      other: 'Прочее',
    },
    compStatus: {
      priority: 'Приоритет',
      allowed: 'Разрешено',
      approval: 'После согласования',
      forbidden: 'Запрещено',
      unknown: 'Нет данных',
    },
    eq: {
      source: 'Исходная нагрузка',
      assigned: 'Распределено',
      unassigned: 'Не распределено',
      ok: 'Контрольное равенство выполняется',
      broken: 'Нарушение контрольного равенства',
    },
    rep: {
      summary: 'Сводная нагрузка кафедры',
      individual: 'Индивидуальная нагрузка преподавателя',
      byDiscipline: 'Распределение по дисциплинам',
      bySemester: 'Распределение по семестрам',
      byProgram: 'Распределение по образовательным программам',
      byKind: 'Распределение по видам занятий',
      unassigned: 'Список нераспределённых часов',
      normDeviation: 'Отчет о недоборе и превышении нормы',
      qualification: 'Соответствие квалификационным требованиям',
      degrees: 'Преподаватели со степенями и званиями',
      protocol: 'Протокол автоматического распределения',
      changes: 'Журнал ручных изменений',
      compare: 'Сравнительный отчет по вариантам',
      uv: 'Нагрузка групп второго высшего образования (УВ)',
      vacancies: 'Нераспределённая нагрузка и расчёт вакансий',
      groupCounts: 'Количество групп и подгрупп (<=36 чел.)',
    },
    codes: {
      INACTIVE: () => 'Преподаватель неактивен',
      UNAVAILABLE: (p) => `Недоступен в ${p.semester}-м семестре`,
      PINNED_OTHER: () => 'Единица закреплена за другим преподавателем',
      NO_COMPETENCE: () => 'Дисциплина/вид занятия не подтверждены в матрице компетенций',
      FORBIDDEN: () => 'Запрещено в матрице компетенций',
      LANG: (p) => `Не владеет языком обучения (${p.lang})`,
      LEVEL: (p) => `Не допущен к уровню (${p.level})`,
      KIND_NOT_ALLOWED: (p) => `Вид занятия не разрешён (${p.kind})`,
      LECTURE_RULE: () => 'Лекции разрешены только PhD/докторам/кандидатам наук, доцентам и профессорам',
      MASTER_DEGREE: () => 'Преподавание в магистратуре/докторантуре требует ученой степени',
      OVER_MAX: (p) => `Превышение максимальной нормы на ${p.over} ч`,
      DEGREE_UNKNOWN: () => 'Ученая степень не заполнена в справочнике',
      APPROVAL_NEEDED: () => 'Требуется согласование по матрице компетенций',
      SEMESTER_IMBALANCE: (p) => `Дисбаланс по семестрам (${p.share}% в одном семестре)`,
      OVERLOAD: (p) => `Превышение нагрузки: ${p.teacher} (${p.total} ч при максимуме ${p.max} ч, +${p.over} ч)`,
      UNDERLOAD: (p) => ('teacher' in (p || {})
        ? `Недобор нагрузки: ${p.teacher} (${p.total} ч при минимуме ${p.min} ч, -${p.short} ч)`
        : `Приоритет добора до минимальной нормы (недоставало ${p?.left ?? 0} ч)`),
      NO_QUAL: (p) => `Нарушение квалификации: ${p.teacher} — ${p.discipline} (${p.reasonCode})`,
      LANG_MISMATCH: (p) => `Несоответствие языка: ${p.teacher} — ${p.discipline} (${p.lang})`,
      MULTI_TEACHER: (p) => `Неделимая секция ${p.unitKey} назначена нескольким преподавателям (${p.count})`,
      BAD_HOURS: (p) => `Ошибка часов в строке ${p.row}: сумма ${p.hTotal} ч vs итого ${p.srcTotal} ч`,
      SOURCE_MISMATCH: (p) => `Расхождение контрольного равенства: ${p.source} != ${p.assigned} + ${p.unassigned}`,
      UNASSIGNED: (p) => `Не распределено: ${p.discipline} (${p.group || 'без группы'}, ${p.semester} сем.) — ${p.hours} ч`,
      NO_CANDIDATE: (p) => `Нет допустимого преподавателя: ${p.discipline} (${p.group || 'без группы'})`,
      DUP_LOAD: (p) => `Дублирование нагрузки (${p.count}x): ${p.discipline}, ${p.group ? `гр. ${p.group}` : 'без группы'}, ${p.semester} сем.`,
      TEACHER_DATA: (p) => `Неполные данные ППС (${p.teacher}): отсутствуют ${p.fields}`,
      SECTION_SIZE: (p) => `Превышен лимит подгруппы (> ${p.max} чел.): ${p.discipline}, ${p.group || 'без группы'} (${p.students} чел.)`,
      GENERIC_UNIT: () => 'Общекафедральная нагрузка (офисные часы / комиссии)',
      PROFILE_MATCH: (p) => `Соответствие профилю и матрице компетенций (${p.status})`,
      HAS_DEGREE: (p) => `Имеется ученая степень (${p.degree})`,
      HAS_TITLE: (p) => `Имеется ученое звание (${p.title})`,
      EXPERIENCE: (p) => `Опыт преподавания дисциплины (${p.years} г.)`,
      LANG_OK: (p) => `Владеет языком обучения (${p.lang})`,
      WITHIN_NORM: (p) => `В пределах годовой нормы (${p.after} из ${p.norm} ч)`,
      WITHIN_MAX: (p) => `В пределах допустимого максимума (${p.after} <= ${p.max} ч)`,
      LOCKED_PRESERVED: () => 'Закреплено вручную и защищено от перераспределения',
      MANUAL_ASSIGN: () => 'Назначено вручную',
      MANUAL_UNASSIGN: () => 'Снято вручную',
    },
    changeActions: {
      assign: 'Назначение',
      unassign: 'Снятие назначения',
      lock: 'Закрепление',
      unlock: 'Снятие закрепления',
      allocate: 'Автораспределение',
      transition: 'Смена статуса',
      undo: 'Отмена изменения',
    },
    changeStates: {
      applied: 'Применено',
      pending: 'Ожидает утверждения',
      rejected: 'Отклонено',
      undone: 'Отменено',
    },
    auditActions: {
      allocate: 'Автораспределение',
      import_teachers: 'Импорт ППС',
      import_load: 'Импорт нагрузки',
      import_etalon: 'Импорт эталона',
      backup: 'Резервная копия',
      propose_assign: 'Предложение назначения',
      propose_unassign: 'Предложение снятия',
      assign: 'Назначение',
      unassign: 'Снятие назначения',
      lock: 'Закрепление',
      unlock: 'Снятие закрепления',
      undo: 'Отмена изменения',
      approve_change: 'Утверждение изменения',
      reject_change: 'Отклонение изменения',
      login: 'Вход в систему',
      logout: 'Выход из системы',
      update_competence: 'Изменение компетенции',
      update_discipline: 'Изменение дисциплины',
      remark_remark: 'Замечание по нагрузке',
      remark_agree: 'Согласование нагрузки ППС',
      update_settings: 'Изменение настроек',
      create_teacher: 'Добавление ППС',
      update_teacher: 'Обновление ППС',
      deactivate_teacher: 'Удаление/деактивация ППС',
      create_user: 'Создание пользователя',
      update_user: 'Обновление пользователя',
      create_variant: 'Создание варианта',
      new_version: 'Новая версия варианта',
      transition_submit: 'Передача на согласование',
      transition_return: 'Возврат на доработку',
      transition_agree: 'Согласование деканатом',
      transition_approve: 'Утверждение варианта',
      transition_new_version: 'Новая версия варианта',
      create_year: 'Создание учебного года',
    },
    entities: {
      users: 'Пользователи',
      variants: 'Варианты',
      imports: 'Импорт',
      system: 'Система',
      change_log: 'Журнал изменений',
      assignments: 'Назначения',
      competence: 'Матрица компетенций',
      disciplines: 'Дисциплины',
      settings: 'Настройки',
      teachers: 'ППС',
      years: 'Учебные годы',
    },
    importFormats: {
      department: 'Кафедральная ведомость',
      template: 'Шаблон',
      teachers: 'Индивидуальная нагрузка ППС',
      etalon: 'Эталон (с ФИО)',
    },
  },
  kk: {
    brand: 'ААЖ · Академиялық жүктеме',
    dept: 'Ақпараттық технологиялар кафедрасы · «Тұран-Астана» университеті',
    logout: 'Шығу',
    loginTitle: 'Жүйеге кіру',
    loginSubtitle: 'Кафедра оқытушыларының академиялық жүктемесін бөлудің автоматтандырылған ақпараттық жүйесі',
    loginBtn: 'Жүйеге кіру',
    loginUser: 'Логин',
    loginPass: 'Құпия сөз',
    demoTitle: 'Рөлдерге демо-кіру',
    nav: {
      dashboard: 'Жиынтық',
      import: 'Импорт',
      teachers: 'Оқытушылар',
      matrix: 'Құзыреттер матрицасы',
      allocation: 'Бөлу',
      controls: 'Бақылау',
      reports: 'Есептер',
      approval: 'Келісу',
      journal: 'Журнал',
      settings: 'Баптаулар',
      my: 'Менің жүктемем',
    },
    roles: {
      admin: 'Әкімші',
      head: 'Кафедра меңгерушісі',
      planner: 'Жауапты маман',
      dean: 'Деканат',
      teacher: 'Оқытушы',
      observer: 'Бақылаушы',
    },
    statuses: {
      draft: 'Жоба',
      imported: 'Деректер импортталды',
      allocating: 'Бөлу орындалуда',
      conflicts: 'Қайшылықтарды жою',
      submitted: 'Келісуге жіберілді',
      returned: 'Пысықтауға қайтарылды',
      agreed: 'Келісілді',
      approved: 'Бекітілді',
      archived: 'Мұрағат нұсқасы',
    },
    levels: {
      bachelor: 'Бакалавриат',
      master: 'Магистратура',
      doctoral: 'Докторантура',
    },
    kinds: {
      lecture: 'Дәріс',
      practice: 'Тәжірибелік',
      lab: 'Зертханалық',
      other: 'Басқа',
    },
    compStatus: {
      priority: 'Басымдықты',
      allowed: 'Рұқсат етілген',
      approval: 'Келісуден кейін',
      forbidden: 'Тыйым салынған',
      unknown: 'Дерек жоқ',
    },
    eq: {
      source: 'Бастапқы жүктеме',
      assigned: 'Бөлінді',
      unassigned: 'Бөлінбеді',
      ok: 'Бақылау теңдігі орындалады',
      broken: 'Бақылау теңдігі бұзылды',
    },
    rep: {
      summary: 'Кафедраның жиынтық жүктемесі',
      individual: 'Оқытушының жеке жүктемесі',
      byDiscipline: 'Пәндер бойынша бөлу',
      bySemester: 'Семестрлер бойынша бөлу',
      byProgram: 'Білім беру бағдарламалары бойынша бөлу',
      byKind: 'Сабақ түрлері бойынша бөлу',
      unassigned: 'Бөлінбеген сағаттар тізімі',
      normDeviation: 'Нормадан ауытқу (жетіспеушілік/артық)',
      qualification: 'Біліктілік талаптарына сәйкестігі',
      degrees: 'Ғылыми дәрежесі мен атағы бар оқытушылар',
      protocol: 'Автоматты бөлу хаттамасы',
      changes: 'Қолмен өзгерістер журналы',
      compare: 'Нұсқаларды салыстырмалы есеп',
      uv: 'Екінші жоғары білім (УВ) топтарының жүктемесі',
      vacancies: 'Бөлінбеген жүктеме және бос орындар (вакансия)',
      groupCounts: 'Топтар мен шағын топтар саны (<=36 адам)',
    },
    codes: {
      INACTIVE: () => 'Оқытушы белсенді емес',
      UNAVAILABLE: (p) => `${p.semester}-семестрде қолжетімсіз`,
      PINNED_OTHER: () => 'Басқа оқытушыға бекітілген',
      NO_COMPETENCE: () => 'Құзыреттер матрицасында расталмаған',
      FORBIDDEN: () => 'Құзыреттер матрицасында тыйым салынған',
      LANG: (p) => `Оқыту тілін білмейді (${p.lang})`,
      LEVEL: (p) => `Оқу деңгейіне рұқсаты жоқ (${p.level})`,
      KIND_NOT_ALLOWED: (p) => `Сабақ түрі рұқсат етілмеген (${p.kind})`,
      LECTURE_RULE: () => 'Дәрістерді тек PhD, ғылым докторлары/кандидаттары, доценттер мен профессорлар жүргізе алады',
      MASTER_DEGREE: () => 'Магистратура/докторантурада сабақ беру үшін ғылыми дәреже қажет',
      OVER_MAX: (p) => `Ең жоғарғы нормадан ${p.over} сағ. артық`,
      DEGREE_UNKNOWN: () => 'Анықтамалықта ғылыми дәреже толтырылмаған',
      APPROVAL_NEEDED: () => 'Құзыреттер матрицасы бойынша келісуді қажет етеді',
      SEMESTER_IMBALANCE: (p) => `Семестрлер теңгерімсіздігі (бір семестрде ${p.share}%)`,
      OVERLOAD: (p) => `Жүктеменің артуы: ${p.teacher} (${p.total} сағ., макс. ${p.max} сағ., +${p.over} сағ.)`,
      UNDERLOAD: (p) => ('teacher' in (p || {})
        ? `Жүктеменің жетіспеуі: ${p.teacher} (${p.total} сағ., мин. ${p.min} сағ., -${p.short} сағ.)`
        : `Ең төменгі нормаға дейін толтыру (жетіспегені ${p?.left ?? 0} сағ.)`),
      NO_QUAL: (p) => `Біліктілік бұзылуы: ${p.teacher} — ${p.discipline} (${p.reasonCode})`,
      LANG_MISMATCH: (p) => `Тіл сәйкессіздігі: ${p.teacher} — ${p.discipline} (${p.lang})`,
      MULTI_TEACHER: (p) => `Бөлінбейтін ${p.unitKey} секциясы бірнеше оқытушыға тағайындалған (${p.count})`,
      BAD_HOURS: (p) => `${p.row}-жолдағы сағат қатесі: ${p.hTotal} vs ${p.srcTotal}`,
      SOURCE_MISMATCH: (p) => `Бақылау теңдігі сәйкес емес: ${p.source} != ${p.assigned} + ${p.unassigned}`,
      UNASSIGNED: (p) => `Бөлінбеген: ${p.discipline} (${p.group || 'топсыз'}, ${p.semester} сем.) — ${p.hours} сағ.`,
      NO_CANDIDATE: (p) => `Лайықты оқытушы жоқ: ${p.discipline} (${p.group || 'топсыз'})`,
      DUP_LOAD: (p) => `Қайталанатын жүктеме (${p.count}x): ${p.discipline}, ${p.group || 'топсыз'}, ${p.semester} сем.`,
      TEACHER_DATA: (p) => `ПОҚ деректері толық емес (${p.teacher}): ${p.fields}`,
      SECTION_SIZE: (p) => `Топ шегінен асты (> ${p.max} адам): ${p.discipline}, ${p.group || 'топсыз'} (${p.students})`,
      GENERIC_UNIT: () => 'Жалпы кафедралық жүктеме (офистік сағат / комиссия)',
      PROFILE_MATCH: (p) => `Бейін мен құзыреттер матрицасына сәйкестігі (${p.status})`,
      HAS_DEGREE: (p) => `Ғылыми дәрежесі бар (${p.degree})`,
      HAS_TITLE: (p) => `Ғылыми атағы бар (${p.title})`,
      EXPERIENCE: (p) => `Пәнді оқыту тәжірибесі (${p.years} ж.)`,
      LANG_OK: (p) => `Оқыту тілін меңгерген (${p.lang})`,
      WITHIN_NORM: (p) => `Жылдық норма шегінде (${p.after} / ${p.norm} сағ.)`,
      WITHIN_MAX: (p) => `Рұқсат етілген максимум шегінде (${p.after} <= ${p.max} сағ.)`,
      LOCKED_PRESERVED: () => 'Қолмен бекітілген және автоматты қайта бөлуден қорғалған',
      MANUAL_ASSIGN: () => 'Қолмен тағайындалды',
      MANUAL_UNASSIGN: () => 'Қолмен алынды',
    },
    changeActions: {
      assign: 'Тағайындау',
      unassign: 'Тағайындауды алу',
      lock: 'Бекіту',
      unlock: 'Бекітуді алу',
      allocate: 'Автоматты бөлу',
      transition: 'Мәртебені өзгерту',
      undo: 'Өзгерісті болдырмау',
    },
    changeStates: {
      applied: 'Қолданылды',
      pending: 'Бекітуді күтуде',
      rejected: 'Қабылданбады',
      undone: 'Болдырылмады',
    },
    auditActions: {
      allocate: 'Автоматты бөлу',
      import_teachers: 'ПОҚ импорты',
      import_load: 'Жүктеме импорты',
      import_etalon: 'Эталон импорты',
      backup: 'Резервтік көшірме',
      propose_assign: 'Тағайындау ұсынысы',
      propose_unassign: 'Алу ұсынысы',
      assign: 'Тағайындау',
      unassign: 'Тағайындауды алу',
      lock: 'Бекіту',
      unlock: 'Бекітуді алу',
      undo: 'Өзгерісті болдырмау',
      approve_change: 'Өзгерісті бекіту',
      reject_change: 'Өзгерісті қабылдамау',
      login: 'Жүйеге кіру',
      logout: 'Жүйеден шығу',
      update_competence: 'Құзыретті өзгерту',
      update_discipline: 'Пәнді өзгерту',
      remark_remark: 'Жүктеме бойынша ескерту',
      remark_agree: 'ПОҚ жүктемесін келісу',
      update_settings: 'Баптауларды өзгерту',
      create_teacher: 'ПОҚ қосу',
      update_teacher: 'ПОҚ жаңарту',
      deactivate_teacher: 'ПОҚ өшіру',
      create_user: 'Пайдаланушы құру',
      update_user: 'Пайдаланушыны жаңарту',
      create_variant: 'Нұсқа құру',
      new_version: 'Нұсқаның жаңа нұсқасы',
      transition_submit: 'Келісуге жіберу',
      transition_return: 'Пысықтауға қайтару',
      transition_agree: 'Деканат келісуі',
      transition_approve: 'Нұсқаны бекіту',
      transition_new_version: 'Нұсқаның жаңа нұсқасы',
      create_year: 'Оқу жылын құру',
    },
    entities: {
      users: 'Пайдаланушылар',
      variants: 'Нұсқалар',
      imports: 'Импорт',
      system: 'Жүйе',
      change_log: 'Өзгерістер журналы',
      assignments: 'Тағайындаулар',
      competence: 'Құзыреттер матрицасы',
      disciplines: 'Пәндер',
      settings: 'Баптаулар',
      teachers: 'ПОҚ',
      years: 'Оқу жылдары',
    },
    importFormats: {
      department: 'Кафедра ведомосі',
      template: 'Үлгі',
      teachers: 'ПОҚ жеке жүктемесі',
      etalon: 'Эталон (Аты-жөнімен)',
    },
  },
};

let currentLang = localStorage.getItem('ais_lang') || 'ru';
if (!DICT[currentLang]) currentLang = 'ru';

function hasKey(lang, key) {
  const parts = String(key).split('.');
  let cur = DICT[lang];
  for (const p of parts) {
    if (cur && typeof cur === 'object' && p in cur) cur = cur[p];
    else return false;
  }
  return cur !== null && cur !== undefined;
}

export function getLang() {
  return currentLang;
}

export function setLang(lang) {
  currentLang = lang === 'kk' ? 'kk' : 'ru';
  localStorage.setItem('ais_lang', currentLang);
  document.documentElement.lang = currentLang;
}

export function t(key, params = {}) {
  const parts = String(key).split('.');
  let cur = DICT[currentLang];
  for (const p of parts) {
    if (cur && typeof cur === 'object' && p in cur) cur = cur[p];
    else {
      cur = null;
      break;
    }
  }
  if (!cur) {
    let fb = DICT.ru;
    for (const p of parts) {
      if (fb && typeof fb === 'object' && p in fb) fb = fb[p];
      else { fb = null; break; }
    }
    cur = fb;
  }
  if (typeof cur === 'function') return cur(params);
  if (typeof cur === 'string') return cur;
  return key;
}

export function tMap(group, code) {
  const c = code == null ? '' : String(code);
  if (!c) return '—';
  const full = `${group}.${c}`;
  if (hasKey(currentLang, full) || hasKey('ru', full)) return t(full);
  return c;
}

export function tCode(code, params = {}) {
  const fn = DICT[currentLang]?.codes?.[code] || DICT.ru.codes[code];
  if (typeof fn === 'function') {
    const nextParams = { ...(params || {}) };
    if (nextParams.status != null && (hasKey(currentLang, `compStatus.${nextParams.status}`) || hasKey('ru', `compStatus.${nextParams.status}`))) {
      nextParams.status = t(`compStatus.${nextParams.status}`);
    }
    if (nextParams.level != null && (hasKey(currentLang, `levels.${nextParams.level}`) || hasKey('ru', `levels.${nextParams.level}`))) {
      nextParams.level = t(`levels.${nextParams.level}`);
    }
    if (nextParams.kind != null && (hasKey(currentLang, `kinds.${nextParams.kind}`) || hasKey('ru', `kinds.${nextParams.kind}`))) {
      nextParams.kind = t(`kinds.${nextParams.kind}`);
    }
    if (nextParams.reasonCode != null) {
      nextParams.reasonCode = tCode(nextParams.reasonCode);
    }
    return fn(nextParams);
  }
  return code;
}

export function statusLabel(status) {
  return t(`statuses.${status}`);
}

export function roleLabel(role) {
  return t(`roles.${role}`);
}
