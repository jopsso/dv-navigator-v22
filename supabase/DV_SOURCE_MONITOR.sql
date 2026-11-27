-- DV Navigator: automated official-source monitor
-- Additive migration. Does not modify payments, subscriptions, users or existing news.
-- Run once in the Supabase SQL Editor after deploying the matching application code.

create extension if not exists pgcrypto;

create table if not exists public.dv_source_monitor_sources (
  source_key text primary key,
  name text not null,
  url text not null,
  description text not null default '',
  is_active boolean not null default true,
  etag text,
  last_modified text,
  content_hash text,
  content_excerpt text,
  last_checked_at timestamptz,
  last_http_status integer,
  last_error text,
  last_changed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint dv_source_monitor_sources_official_url check (
    url ~ '^https://(travel\.state\.gov|dvprogram\.state\.gov)(/|$)' or
    url ~ '^https://www\.federalregister\.gov/api/v1/documents\.json(\?|$)'
  )
);

create table if not exists public.dv_source_monitor_runs (
  id uuid primary key default gen_random_uuid(),
  triggered_by text not null check (triggered_by in ('scheduled', 'manual')),
  status text not null default 'running' check (status in ('running', 'success', 'partial', 'failed')),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  checked_count integer not null default 0,
  changed_count integer not null default 0,
  error_count integer not null default 0,
  summary jsonb not null default '{}'::jsonb
);

create table if not exists public.dv_source_monitor_events (
  id uuid primary key default gen_random_uuid(),
  source_key text not null references public.dv_source_monitor_sources(source_key) on delete cascade,
  content_hash text not null,
  previous_hash text,
  title text not null,
  summary text not null,
  content_excerpt text not null default '',
  detected_at timestamptz not null default now(),
  run_id uuid references public.dv_source_monitor_runs(id) on delete set null,
  news_article_id uuid references public.news_articles(id) on delete set null,
  unique (source_key, content_hash)
);

create index if not exists dv_source_monitor_runs_started_idx
  on public.dv_source_monitor_runs(started_at desc);
create index if not exists dv_source_monitor_events_detected_idx
  on public.dv_source_monitor_events(detected_at desc);
create index if not exists dv_source_monitor_events_source_idx
  on public.dv_source_monitor_events(source_key, detected_at desc);

insert into public.dv_source_monitor_sources (source_key, name, url, description)
values
  ('dv-program', 'Страница программы Diversity Visa', 'https://travel.state.gov/content/travel/en/us-visas/immigrate/diversity-visa-program-entry.html', 'Основная страница Госдепартамента о программе Diversity Visa.'),
  ('dv-instructions', 'Официальные инструкции Diversity Visa', 'https://travel.state.gov/content/travel/en/us-visas/immigrate/diversity-visa-program-entry/diversity-visa-instructions.html', 'Инструкции Госдепартамента по участию и требованиям DV.'),
  ('visa-bulletin', 'Visa Bulletin Госдепартамента', 'https://travel.state.gov/content/travel/en/legal/visa-law0/visa-bulletin.html', 'Официальные ежемесячные Visa Bulletin, включая таблицы Diversity Visa.'),
  ('edv-status-check', 'Electronic Diversity Visa / Entrant Status Check', 'https://dvprogram.state.gov/', 'Официальный портал E-DV и проверки статуса заявки.'),
  ('travel-visa-newsroom', 'Визовые новости Госдепартамента', 'https://travel.state.gov/en/newsroom.html?facetsTSGSearch=tsg_aem%3Anewsroom__tsg_aem%3Anewsroom%2Fvisas', 'Официальная категория Visas в новой ленте Travel.State.Gov. Новости по разным визовым категориям требуют ручной проверки релевантности DV.'),
  ('dv-issuance-guidance', 'Официальные обновления по Diversity Visa', 'https://travel.state.gov/en/newsroom/visas/2025/diversity-visa-issuance-updated-guidance.html', 'Официальная публикация Travel.State.Gov с разъяснениями по Diversity Visa.'),
  ('federal-register-dv', 'Federal Register — публикации Госдепартамента по DV', 'https://www.federalregister.gov/api/v1/documents.json?conditions%5Bagencies%5D%5B%5D=state-department&conditions%5Bterm%5D=Diversity%20Visa&per_page=100&order=newest', 'Поисковая лента Federal Register (NARA) для обнаружения правил и уведомлений Department of State по Diversity Visa. Сигнал требует сверки с официальным PDF на GovInfo; не заменяет Visa Bulletin.')
on conflict (source_key) do update
set name = excluded.name,
    url = excluded.url,
    description = excluded.description,
    updated_at = now();

alter table public.dv_source_monitor_sources enable row level security;
alter table public.dv_source_monitor_runs enable row level security;
alter table public.dv_source_monitor_events enable row level security;

revoke all on public.dv_source_monitor_sources from public, anon, authenticated;
revoke all on public.dv_source_monitor_runs from public, anon, authenticated;
revoke all on public.dv_source_monitor_events from public, anon, authenticated;
grant select, insert, update, delete on public.dv_source_monitor_sources to service_role;
grant select, insert, update, delete on public.dv_source_monitor_runs to service_role;
grant select, insert, update, delete on public.dv_source_monitor_events to service_role;

create or replace function public.record_dv_source_monitor_check(
  p_source_key text,
  p_http_status integer,
  p_page_hash text,
  p_etag text,
  p_last_modified text,
  p_content_excerpt text,
  p_run_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_source public.dv_source_monitor_sources%rowtype;
  v_first_seen boolean;
  v_changed boolean;
  v_event_id uuid;
  v_news_id uuid;
  v_title text;
  v_summary text;
begin
  select * into v_source
  from public.dv_source_monitor_sources
  where source_key = p_source_key
  for update;

  if not found then
    raise exception 'Unknown DV source key: %', p_source_key;
  end if;

  if p_http_status = 304 then
    update public.dv_source_monitor_sources
    set last_checked_at = now(),
        last_http_status = 304,
        last_error = null,
        etag = coalesce(p_etag, etag),
        last_modified = coalesce(p_last_modified, last_modified),
        updated_at = now()
    where source_key = p_source_key;

    return jsonb_build_object('first_seen', false, 'changed', false, 'not_modified', true, 'news_article_id', null);
  end if;

  if p_http_status < 200 or p_http_status >= 300 then
    raise exception 'Unexpected source HTTP status: %', p_http_status;
  end if;

  if p_page_hash is null or p_page_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid SHA-256 page hash';
  end if;

  v_first_seen := v_source.content_hash is null;
  v_changed := not v_first_seen and v_source.content_hash is distinct from p_page_hash;

  update public.dv_source_monitor_sources
  set content_hash = p_page_hash,
      content_excerpt = left(coalesce(p_content_excerpt, ''), 6000),
      etag = p_etag,
      last_modified = p_last_modified,
      last_checked_at = now(),
      last_http_status = p_http_status,
      last_error = null,
      last_changed_at = case when v_changed then now() else last_changed_at end,
      updated_at = now()
  where source_key = p_source_key;

  if v_changed then
    v_title := left('Проверить обновление: ' || v_source.name || ' · ' || to_char(now() at time zone 'UTC', 'YYYY-MM-DD HH24:MI UTC'), 180);
    v_summary := 'Автоматическая проверка обнаружила изменение текстового содержимого официальной страницы. Это технический сигнал, а не подтверждение изменения правил DV. Требуется ручная сверка первоисточника.';

    insert into public.dv_source_monitor_events (
      source_key, content_hash, previous_hash, title, summary, content_excerpt, run_id
    ) values (
      p_source_key, p_page_hash, v_source.content_hash, v_title, v_summary,
      left(coalesce(p_content_excerpt, ''), 6000), p_run_id
    )
    on conflict (source_key, content_hash) do nothing
    returning id into v_event_id;

    if v_event_id is not null then
      insert into public.news_articles (
        title, category, summary, body, cycle, source_name, source_url,
        status, published_at, last_verified_at, created_by, updated_by, updated_at
      ) values (
        v_title,
        'Автоматическое обнаружение',
        v_summary,
        'Изменение обнаружено автоматическим сравнением текстового содержимого страницы. Система не определяет юридический смысл изменений и не подтверждает новые требования.' ||
          E'\n\nИсточник: ' || v_source.name || E'\n' || v_source.url ||
          E'\n\nФрагмент текущего текста страницы:' || E'\n' || left(coalesce(p_content_excerpt, ''), 6000) ||
          E'\n\nДействие администратора: откройте первоисточник, сравните новую редакцию с предыдущей и только после ручной проверки решите, нужна ли публикация.',
        null,
        v_source.name,
        v_source.url,
        'draft',
        null,
        null,
        null,
        null,
        now()
      ) returning id into v_news_id;

      update public.dv_source_monitor_events
      set news_article_id = v_news_id
      where id = v_event_id;
    end if;
  end if;

  return jsonb_build_object(
    'first_seen', v_first_seen,
    'changed', v_changed and v_event_id is not null,
    'duplicate', v_changed and v_event_id is null,
    'news_article_id', v_news_id
  );
end;
$$;

revoke all on function public.record_dv_source_monitor_check(text, integer, text, text, text, text, uuid) from public, anon, authenticated;
grant execute on function public.record_dv_source_monitor_check(text, integer, text, text, text, text, uuid) to service_role;

comment on table public.dv_source_monitor_sources is
  'Server-only state for daily text comparisons of official U.S. Department of State Diversity Visa pages.';
comment on table public.dv_source_monitor_events is
  'Detected official-page text changes. Each event creates an unpublished draft in news_articles.';
