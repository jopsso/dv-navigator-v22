-- DV Navigator: allow an additional official Federal Register API source.
-- Run once in Supabase SQL Editor after deploying the matching application code.
-- Additive and limited to the DV source monitor allowlist.

alter table public.dv_source_monitor_sources
  drop constraint if exists dv_source_monitor_sources_official_url;

alter table public.dv_source_monitor_sources
  add constraint dv_source_monitor_sources_official_url check (
    url ~ '^https://(travel\.state\.gov|dvprogram\.state\.gov)(/|$)' or
    url ~ '^https://www\.federalregister\.gov/api/v1/documents\.json(\?|$)'
  );

insert into public.dv_source_monitor_sources (source_key, name, url, description)
values (
  'federal-register-dv',
  'Federal Register — публикации Госдепартамента по DV',
  'https://www.federalregister.gov/api/v1/documents.json?conditions%5Bagencies%5D%5B%5D=state-department&conditions%5Bterm%5D=Diversity%20Visa&per_page=100&order=newest',
  'Поисковая лента Federal Register (NARA) для обнаружения правил и уведомлений Department of State по Diversity Visa. Сигнал требует сверки с официальным PDF на GovInfo; не заменяет Visa Bulletin.'
)
on conflict (source_key) do update
set name = excluded.name,
    url = excluded.url,
    description = excluded.description,
    updated_at = now();

notify pgrst, 'reload schema';
