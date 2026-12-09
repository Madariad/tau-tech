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
      UNDERLOAD: (p) => `Недобор нагрузки: ${p.teacher} (${p.total} ч при минимуме ${p.min} ч, -${p.short} ч)`,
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
      UNDERLOAD: (p) => `Жүктеменің жетіспеуі: ${p.teacher} (${p.total} сағ., мин. ${p.min} сағ., -${p.short} сағ.)`,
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
  },
};

let currentLang = localStorage.getItem('ais_lang') || 'ru';
if (!DICT[currentLang]) currentLang = 'ru';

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

export function tCode(code, params = {}) {
  const fn = DICT[currentLang]?.codes?.[code] || DICT.ru.codes[code];
  if (typeof fn === 'function') return fn(params || {});
  return code;
}

export function statusLabel(status) {
  return t(`statuses.${status}`);
}

export function roleLabel(role) {
  return t(`roles.${role}`);
}
