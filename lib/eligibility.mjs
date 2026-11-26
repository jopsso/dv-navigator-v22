import { COUNTRIES } from './countries.mjs';

function countryStanding(countryCode, cycleConfig) {
  if (!countryCode) return { status: 'unknown', label: 'Страна не указана' };
  const country = COUNTRIES.find(item => item.code === countryCode);
  if (!country) {
    return { status: 'manual', label: countryCode, message: 'Не удалось сопоставить код с каталогом стран. Требуется ручная проверка по официальным инструкциям.' };
  }
  if (country.territory) {
    return {
      status: 'manual',
      label: country.label,
      message: 'Для зависимых территорий и специальных административных районов правила могут относить место рождения к другой стране допуска. Нужна ручная сверка с инструкциями цикла.',
    };
  }
  if (!cycleConfig || !cycleConfig.is_verified) {
    return {
      status: 'pending',
      label: country?.label || countryCode,
      message: 'Официальный список стран для этого цикла ещё не подтверждён в DV Navigator. Приложение не будет угадывать статус страны.',
    };
  }
  const excluded = (cycleConfig.excluded_country_codes || []).map(code => String(code).toUpperCase());
  if (excluded.includes(countryCode)) {
    return {
      status: 'excluded',
      label: country?.label || countryCode,
      message: 'Эта страна указана в проверенном списке стран, natives которых не допускаются к выбранному циклу.',
    };
  }
  return {
    status: 'eligible',
    label: country?.label || countryCode,
    message: 'Страна не включена в проверенный список исключений для выбранного цикла. Это предварительная проверка chargeability, а не решение Госдепартамента.',
  };
}

function assessCountryPath(form, cycleConfig, configError) {
  if (configError || !cycleConfig || !cycleConfig.is_verified) {
    return {
      status: 'review',
      route: 'Не определён',
      message: configError
        ? 'Не удалось получить подтверждённый список стран для этого цикла. Проверьте миграцию Eligibility Checker и настройки Supabase.'
        : 'Список исключённых стран для выбранного цикла не подтверждён администратором по официальным инструкциям. Поэтому нельзя надёжно определить страну допуска.',
      birth: countryStanding(form.birthCountry, cycleConfig),
    };
  }

  const birth = countryStanding(form.birthCountry, cycleConfig);
  if (birth.status === 'eligible') {
    return {
      status: 'pass',
      route: 'Страна рождения',
      message: `Основной путь предварительно подходит: ${birth.label} не включена в проверенный список исключений.`,
      birth,
    };
  }
  if (birth.status === 'manual' || birth.status === 'pending' || birth.status === 'unknown') {
    return {
      status: 'review',
      route: 'Требуется ручная проверка',
      message: birth.message || 'Нужно уточнить место рождения и его chargeability по официальным инструкциям.',
      birth,
    };
  }

  // Alternate chargeability through a derivative spouse requires both spouses to be included,
  // eligible, issued DVs, and enter the United States together.
  let spouseStatus = 'not_claimed';
  if (form.marriedAtEntry === 'yes' && form.spouseWillEnterTogether === 'yes' && form.spouseCountry) {
    const spouse = countryStanding(form.spouseCountry, cycleConfig);
    if (spouse.status === 'eligible') {
      return {
        status: 'pass',
        route: 'Страна рождения супруга/супруги',
        message: `Возможен альтернативный путь через страну рождения супруга/супруги (${spouse.label}), если оба супруга указаны в выбранной заявке, оба получат визы и въедут в США вместе.`,
        birth,
        spouse,
      };
    }
    spouseStatus = spouse.status === 'excluded' ? 'failed' : 'pending';
  } else if (form.marriedAtEntry === 'yes' && (form.spouseWillEnterTogether === 'unknown' || (form.spouseWillEnterTogether === 'yes' && !form.spouseCountry))) {
    spouseStatus = 'pending';
  } else if (form.marriedAtEntry === 'unknown') {
    spouseStatus = 'pending';
  }

  // Parent chargeability is possible only if neither parent was born in nor resident
  // in the applicant's country of birth when the applicant was born.
  let parentStatus = 'not_claimed';
  if (form.parentBornOrResidentInBirthCountry === 'no') {
    const parentCountries = [form.motherCountry, form.fatherCountry].filter(Boolean);
    if (!parentCountries.length) {
      parentStatus = 'pending';
    } else {
      const parentStandings = parentCountries.map(code => countryStanding(code, cycleConfig));
      if (parentStandings.some(item => item.status === 'eligible')) {
        const matched = parentStandings.find(item => item.status === 'eligible');
        return {
          status: 'pass',
          route: 'Страна рождения родителя',
          message: `Возможен альтернативный путь через страну рождения родителя (${matched.label}), поскольку вы указали, что ни один из родителей не был рождён или проживал в стране вашего рождения на момент вашего рождения.`,
          birth,
          parent: matched,
        };
      }
      parentStatus = parentStandings.some(item => ['pending', 'manual', 'unknown'].includes(item.status)) ? 'pending' : 'failed';
    }
  } else if (form.parentBornOrResidentInBirthCountry === 'unknown') {
    parentStatus = 'pending';
  } else {
    parentStatus = 'failed';
  }

  if (spouseStatus === 'pending' || parentStatus === 'pending') {
    return {
      status: 'review',
      route: 'Альтернативная страна не подтверждена',
      message: 'Страна рождения не подходит по проверенному списку исключений. Для альтернативного пути недостаточно данных или требуется дополнительная проверка условий через супруга либо родителей.',
      birth,
    };
  }
  return {
    status: 'fail',
    route: 'Подходящий путь не установлен',
    message: 'По указанным ответам страна рождения входит в список исключений, а условия альтернативного выбора страны через супруга или родителей не подтверждены.',
    birth,
  };
}

function assessQualification(form) {
  if (form.education === 'completed') {
    return {
      status: 'pass',
      label: 'Образовательное требование предварительно выполнено',
      message: 'Вы указали успешное завершение формального 12-летнего курса начального и среднего образования либо сопоставимого курса в другой стране.',
    };
  }

  const definitiveWorkFailure = form.workTwoYearsLastFive === 'no' || form.workJobZone45 === 'no' || form.workSvp7Plus === 'no';
  const workPass = form.workTwoYearsLastFive === 'yes' && form.workJobZone45 === 'yes' && form.workSvp7Plus === 'yes';
  if (workPass) {
    return {
      status: 'pass',
      label: 'Трудовой стаж предварительно соответствует критериям',
      message: 'Вы указали не менее двух лет опыта за последние пять лет, Job Zone 4 или 5 и SVP 7.0 или выше. Окончательная оценка зависит от конкретной профессии и документов.',
    };
  }
  if (form.education === 'unsure') {
    return {
      status: 'review',
      label: 'Нужна проверка документов об образовании',
      message: 'Вы не уверены, соответствует ли ваше образование формальному 12-летнему курсу. Даже если трудовой путь не подтверждён, документы об образовании требуют отдельной оценки.',
    };
  }
  if (definitiveWorkFailure) {
    return {
      status: 'fail',
      label: 'Квалификационное требование не подтверждается',
      message: 'По ответам отсутствует одно или несколько обязательных условий альтернативного трудового пути. GED, сертификат эквивалентности или неформальное обучение сами по себе не заменяют требуемый формальный курс образования.',
    };
  }
  return {
    status: 'review',
    label: 'Нужна проверка образования или профессии',
    message: 'Не удалось подтвердить ни завершённый формальный 12-летний курс, ни все критерии трудового пути. Проверьте профессию в O*NET и документы об образовании.',
  };
}

export function evaluateDvEligibility(form, cycleConfig, configError = '') {
  const country = assessCountryPath(form, cycleConfig, configError);
  const qualification = assessQualification(form);
  const overallStatus = country.status === 'fail' || qualification.status === 'fail'
    ? 'fail'
    : country.status === 'pass' && qualification.status === 'pass'
      ? 'pass'
      : 'review';
  return {
    country,
    qualification,
    overallStatus,
    overallLabel: overallStatus === 'pass'
      ? 'Оба базовых условия предварительно подтверждены'
      : overallStatus === 'fail'
        ? 'Одно или несколько условий не подтверждаются'
        : 'Требуется дополнительная проверка',
    summary: overallStatus === 'pass'
      ? 'По указанным ответам оба базовых элемента предварительно соответствуют проверяемым критериям. Это не гарантирует допуск, отбор или выдачу визы.'
      : overallStatus === 'fail'
        ? 'По указанным ответам как минимум одно базовое требование не выполнено. Перед любым решением сверяйте обстоятельства и документы с официальными инструкциями.'
        : 'Нельзя сделать надёжный вывод: не подтверждён официальный список стран цикла или некоторые ответы требуют уточнения.',
    cycleListVerified: Boolean(cycleConfig?.is_verified),
  };
}
