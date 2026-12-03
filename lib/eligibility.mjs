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
      label: country.label || countryCode,
      message: 'В DV Navigator пока нет подтверждённого перечня исключённых стран для выбранного цикла. Поэтому автоматический вывод по стране рождения пока невозможен.',
    };
  }
  const excluded = (cycleConfig.excluded_country_codes || []).map(code => String(code).toUpperCase());
  if (excluded.includes(String(countryCode).toUpperCase())) {
    return {
      status: 'excluded',
      label: country.label || countryCode,
      message: 'Эта страна указана в проверенном списке стран, natives которых не допускаются к выбранному циклу.',
    };
  }
  return {
    status: 'eligible',
    label: country.label || countryCode,
    message: 'Страна не включена в проверенный список исключений для выбранного цикла. Это предварительная проверка chargeability, а не решение Госдепартамента.',
  };
}

/**
 * Used by the wizard to omit derivative chargeability questions only when
 * the selected cycle list is verified and the place of birth is eligible.
 * Unknown, unverified, and territory cases must continue to manual review.
 */
export function isBirthCountryEligible(countryCode, cycleConfig) {
  return countryStanding(countryCode, cycleConfig).status === 'eligible';
}

function assessCountryPath(form, cycleConfig, configError) {
  if (configError || !cycleConfig || !cycleConfig.is_verified) {
    return {
      status: 'review',
      route: 'Не определён',
      message: configError
        ? 'Не удалось загрузить подтверждённый перечень исключённых стран для выбранного цикла. До сверки с официальными инструкциями статус страны нельзя определить автоматически.'
        : 'В DV Navigator пока нет подтверждённого перечня исключённых стран для выбранного цикла. Поэтому автоматический вывод по стране рождения пока невозможен.',
      birth: countryStanding(form.birthCountry, cycleConfig),
    };
  }

  const birth = countryStanding(form.birthCountry, cycleConfig);
  if (birth.status === 'eligible') {
    return {
      status: 'pass',
      route: 'Страна рождения',
      message: 'Основной путь предварительно подходит: ' + birth.label + ' не включена в проверенный список исключений.',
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

  // Derivative chargeability through a spouse requires the spouse to be
  // included in the same entry and both spouses to enter the United States together.
  let spouseStatus = 'not_claimed';
  if (form.marriedAtEntry === 'yes' && form.spouseWillEnterTogether === 'yes' && form.spouseCountry) {
    const spouse = countryStanding(form.spouseCountry, cycleConfig);
    if (spouse.status === 'eligible') {
      return {
        status: 'pass',
        route: 'Страна рождения супруга/супруги',
        message: 'Возможен альтернативный путь через страну рождения супруга/супруги (' + spouse.label + '), если оба супруга указаны в выбранной заявке, оба получат визы и въедут в США вместе.',
        birth,
        spouse,
      };
    }
    spouseStatus = spouse.status === 'excluded' ? 'failed' : 'pending';
  } else if (form.marriedAtEntry === 'yes' && form.spouseWillEnterTogether !== 'no') {
    spouseStatus = 'pending';
  } else if (!['yes', 'no'].includes(form.marriedAtEntry)) {
    spouseStatus = 'pending';
  }

  // A parent-based route can apply only when neither parent was born in nor
  // resident in the applicant's country of birth when the applicant was born.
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
          message: 'Возможен альтернативный путь через страну рождения родителя (' + matched.label + '), поскольку вы указали, что ни один из родителей не был рождён или проживал в стране вашего рождения на момент вашего рождения.',
          birth,
          parent: matched,
        };
      }
      parentStatus = parentStandings.some(item => ['pending', 'manual', 'unknown'].includes(item.status)) ? 'pending' : 'failed';
    }
  } else if (form.parentBornOrResidentInBirthCountry === 'unknown') {
    parentStatus = 'pending';
  } else if (form.parentBornOrResidentInBirthCountry === 'yes') {
    parentStatus = 'failed';
  } else {
    parentStatus = 'pending';
  }

  if (spouseStatus === 'pending' || parentStatus === 'pending') {
    return {
      status: 'review',
      route: 'Альтернативная страна не подтверждена',
      message: 'Страна рождения входит в проверенный список исключений. Для альтернативного пути недостаточно данных или требуется уточнить условия через супруга либо родителей.',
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

function workQualificationAnswer(form) {
  if (['yes', 'no', 'unknown'].includes(form.workQualificationConfirmed)) {
    return form.workQualificationConfirmed;
  }
  // Read previously saved forms created before Job Zone and SVP were combined.
  if (form.workJobZone45 === 'no' || form.workSvp7Plus === 'no') return 'no';
  if (form.workJobZone45 === 'yes' && form.workSvp7Plus === 'yes') return 'yes';
  if (form.workJobZone45 === 'unknown' || form.workSvp7Plus === 'unknown') return 'unknown';
  return '';
}

export function hasCompleteChargeabilityAnswers(form = {}) {
  if (!['yes', 'no'].includes(form.marriedAtEntry)) return false;
  if (!['yes', 'no', 'unknown'].includes(form.parentBornOrResidentInBirthCountry)) return false;

  if (form.marriedAtEntry === 'yes') {
    if (!['yes', 'no', 'unknown'].includes(form.spouseWillEnterTogether)) return false;
    if (form.spouseWillEnterTogether !== 'no' && !form.spouseCountry) return false;
  }

  if (form.parentBornOrResidentInBirthCountry === 'no') {
    if (!form.motherCountry || !form.fatherCountry) return false;
  }

  return true;
}

export function hasCompleteQualificationAnswers(form = {}) {
  if (!['completed', 'not_completed', 'unsure', 'ged_only', 'correspondence_only'].includes(form.education)) {
    return false;
  }

  const requiresWorkRoute = ['not_completed', 'ged_only', 'correspondence_only'].includes(form.education);
  if (!requiresWorkRoute) return true;

  return ['yes', 'no'].includes(form.workTwoYearsLastFive)
    && ['yes', 'no', 'unknown'].includes(workQualificationAnswer(form));
}

function assessQualification(form) {
  if (form.education === 'completed') {
    return {
      status: 'pass',
      label: 'Образовательное требование предварительно выполнено',
      message: 'Вы указали успешное завершение формального 12-летнего курса начального и среднего образования либо сопоставимого курса в другой стране.',
    };
  }

  // Keep support for older saved answers (GED / correspondence), while the
  // current interface exposes only the clear Yes / No / Not sure choices.
  const requiresWorkRoute = ['not_completed', 'ged_only', 'correspondence_only'].includes(form.education);
  if (!requiresWorkRoute) {
    return {
      status: 'review',
      label: 'Нужна проверка документов об образовании',
      message: 'Нужно уточнить, соответствует ли ваше образование формальному 12-летнему курсу. До этого нельзя подтвердить образовательный или трудовой путь.',
    };
  }

  const workQualification = workQualificationAnswer(form);
  const definitiveWorkFailure = form.workTwoYearsLastFive === 'no' || workQualification === 'no';
  const workPass = form.workTwoYearsLastFive === 'yes' && workQualification === 'yes';
  if (workPass) {
    return {
      status: 'pass',
      label: 'Трудовой стаж предварительно соответствует критериям',
      message: 'Вы указали не менее двух лет опыта за последние пять лет и подтвердили, что профессия соответствует уровню Job Zone 4–5 / SVP 7.0+ в O*NET. Окончательная оценка зависит от конкретной профессии и подтверждающих документов.',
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
    message: 'Не удалось подтвердить завершённый формальный 12-летний курс или все критерии трудового пути. Сверьте профессию с базой O*NET и подготовьте документы об образовании и опыте.',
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
  const dv2027CountryListPending = form.cycle === 'DV-2027'
    && (!cycleConfig?.is_verified || Boolean(configError))
    && country.status === 'review'
    && qualification.status === 'pass';
  return {
    country,
    qualification,
    overallStatus,
    overallLabel: overallStatus === 'pass'
      ? 'Предварительно: вы подходите'
      : overallStatus === 'fail'
        ? 'Одно из условий не выполнено'
        : 'Нужно уточнить детали',
    summary: overallStatus === 'pass'
      ? 'По вашим ответам страна рождения и квалификация предварительно соответствуют основным критериям. Это не гарантирует отбор или выдачу визы.'
      : overallStatus === 'fail'
        ? 'По указанным ответам одно или несколько основных условий не подтверждаются. Перед любым решением сверьте обстоятельства и документы с официальными инструкциями.'
        : dv2027CountryListPending
          ? 'Официальный список стран для цикла DV-2027 ещё не опубликован, поэтому статус по стране предварительный. По образованию требования выполнены.'
          : 'Для надёжного вывода нужно уточнить отдельные ответы и документы или дождаться подтверждения списка стран выбранного цикла.',
    cycleListVerified: Boolean(cycleConfig?.is_verified),
  };
}
