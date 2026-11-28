export const DV_OFFICIAL_SOURCES = Object.freeze([
  {
    sourceKey: 'federal-register-dv',
    name: 'Federal Register — документы Госдепартамента по DV',
    url: 'https://www.federalregister.gov/api/v1/documents.json?conditions%5Bagencies%5D%5B%5D=state-department&conditions%5Bterm%5D=Diversity%20Visa&per_page=100&order=newest',
    authority: 'National Archives and Records Administration / Federal Register',
    monitoring: 'automated',
    coverage: 'Федеральные правила, уведомления и публикации Госдепартамента. Дата публикации документа сохраняется отдельно в текстовом снимке.',
    limitation: 'Не заменяет Visa Bulletin, страницу инструкций DV или Entrant Status Check.',
  },
  {
    sourceKey: 'travel-visa-newsroom',
    name: 'Госдепартамент — Visa Newsroom',
    url: 'https://travel.state.gov/en/newsroom.html?facetsTSGSearch=tsg_aem%3Anewsroom__tsg_aem%3Anewsroom%2Fvisas',
    authority: 'U.S. Department of State — Bureau of Consular Affairs',
    monitoring: 'manual',
    coverage: 'Объявления по визам, включая сообщения, которые могут затрагивать Diversity Visa.',
    limitation: 'Страница доступна для ручной проверки; прямой автоматический запрос с сервера ранее возвращал HTTP 403.',
  },
  {
    sourceKey: 'dv-issuance-guidance',
    name: 'Госдепартамент — обновлённые разъяснения по выдаче DV-виз',
    url: 'https://travel.state.gov/en/newsroom/visas/2025/diversity-visa-issuance-updated-guidance.html',
    authority: 'U.S. Department of State — Bureau of Consular Affairs',
    monitoring: 'manual',
    officialPublishedAt: '2026-08-31',
    priority: 'critical',
    coverage: 'Официальное разъяснение о приостановке выдачи Diversity Visas; на странице отдельно описан статус заявлений и интервью.',
    limitation: 'Перед консультацией нужно повторно открыть страницу и проверить, не опубликовано ли более позднее обновление. Это не персональная оценка дела.',
  },
  {
    sourceKey: 'dv-program',
    name: 'Госдепартамент — программа Diversity Visa',
    url: 'https://travel.state.gov/content/travel/en/us-visas/immigrate/diversity-visa-program-entry.html',
    authority: 'U.S. Department of State',
    monitoring: 'manual',
    coverage: 'Официальная обзорная страница программы DV и переходы к инструкциям.',
    limitation: 'Не использовать без проверки года программы и даты актуальности конкретной инструкции. Серверный запрос ранее возвращал HTTP 403.',
  },
  {
    sourceKey: 'dv-instructions',
    name: 'Госдепартамент — инструкции Diversity Visa',
    url: 'https://travel.state.gov/content/travel/en/us-visas/immigrate/diversity-visa-program-entry/diversity-visa-instructions.html',
    authority: 'U.S. Department of State',
    monitoring: 'manual',
    coverage: 'Официальные инструкции по подаче заявки и требованиям программы.',
    limitation: 'Требования строго привязаны к конкретному циклу DV; не переносить правила старого цикла на новый. Серверный запрос ранее возвращал HTTP 403.',
  },
  {
    sourceKey: 'visa-bulletin',
    name: 'Госдепартамент — Visa Bulletin',
    url: 'https://travel.state.gov/content/travel/en/legal/visa-law0/visa-bulletin.html',
    authority: 'U.S. Department of State — Visa Office',
    monitoring: 'manual',
    coverage: 'Ежемесячные бюллетени о доступности визовых номеров. Полезно для этапа после отбора, но не подтверждает выигрыш или индивидуальную готовность дела.',
    limitation: 'Это не Entrant Status Check и не гарантия выдачи визы. Серверный запрос ранее возвращал HTTP 403.',
  },
  {
    sourceKey: 'edv-status-check',
    name: 'Electronic Diversity Visa — Entrant Status Check',
    url: 'https://dvprogram.state.gov/',
    authority: 'U.S. Department of State',
    monitoring: 'manual',
    coverage: 'Официальный портал для проверки результата участником.',
    limitation: 'Не автоматизировать вход и не собирать confirmation number или другие чувствительные данные. Серверный запрос ранее возвращал HTTP 403.',
  },
]);

export function buildDvOfficialSourceCatalog(monitoredSources = []) {
  const byKey = new Map((Array.isArray(monitoredSources) ? monitoredSources : [])
    .map(source => [source.source_key, source]));

  return DV_OFFICIAL_SOURCES.map(source => {
    const monitored = byKey.get(source.sourceKey);
    return {
      ...source,
      monitoringStatus: source.monitoring === 'automated'
        ? monitored?.is_active ? 'active' : 'not_configured'
        : 'manual',
      lastCheckedAt: monitored?.last_checked_at || null,
      lastHttpStatus: monitored?.last_http_status ?? null,
      lastError: monitored?.last_error || null,
      lastChangedAt: monitored?.last_changed_at || null,
    };
  });
}
