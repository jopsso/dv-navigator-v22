'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { triggerHaptic } from '../GlobalProvider';
import { supabase } from '../../lib/supabase';
import { Icon } from '../components/AppUi';

const NEWS_BODY_HEADINGS = new Set([
  'Что произошло',
  'Что действует сейчас',
  'Что означает решение',
  'Важное разграничение',
  'Что это означает для заявителя',
  'Что делать заявителю',
  'Требование к паспорту',
  'Регистрационный сбор',
  'Что подготовить заранее',
  'Официальные источники',
  'Редакционная отметка',
]);

function renderNewsText(value) {
  const parts = String(value || '').split(/(https:\/\/[^\s]+)/g);

  return parts.map((part, index) => {
    if (!part.startsWith('https://')) return part;

    const cleanUrl = part.replace(/[),.;]+$/, '');
    const trailing = part.slice(cleanUrl.length);
    let label = 'Официальный документ';
    try {
      label = new URL(cleanUrl).hostname;
    } catch {}

    return (
      <span key={index}>
        <a className="news-source-inline-link" href={cleanUrl} target="_blank" rel="noreferrer noopener">
          {label} ↗
        </a>
        {trailing}
      </span>
    );
  });
}

function renderNewsBody(body) {
  const slash = String.fromCharCode(92);
  const normalized = String(body || '')
    .replaceAll(slash + 'r' + slash + 'n', '\n')
    .replaceAll(slash + 'n', '\n')
    .replaceAll(slash + 'r', '\n')
    .replace(/\r\n?/g, '\n')
    .trim();

  if (!normalized) return null;

  const blocks = normalized.split(/\n[\t ]*\n+/).map((block) => block.trim()).filter(Boolean);

  return (
    <div className="news-body">
      {blocks.map((block, index) => {
        const lines = block.split('\\n');
        const heading = lines[0]?.trim();

        if (NEWS_BODY_HEADINGS.has(heading) && lines.length > 1) {
          return (
            <section className="news-body-section" key={index}>
              <h3>{heading}</h3>
              <p>{renderNewsText(lines.slice(1).join('\\n'))}</p>
            </section>
          );
        }

        return <p className="news-body-paragraph" key={index}>{renderNewsText(block)}</p>;
      })}
    </div>
  );
}

export default function NewsPage() {
  const router = useRouter();
  const [news, setNews] = useState([]);
  const [newsCycleFilter, setNewsCycleFilter] = useState('all');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      return undefined;
    }

    let active = true;

    supabase.from('news_articles')
      .select('id,title,category,summary,body,cycle,source_name,source_url,published_at,last_verified_at')
      .eq('status', 'published')
      .order('published_at', { ascending: false })
      .limit(100)
      .then(({ data, error }) => {
        if (!active) return;
        if (!error) setNews(data || []);
        setLoading(false);
      })
      .catch(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const newsCycles = useMemo(
    () => [...new Set(news.map((item) => item.cycle).filter(Boolean))].sort().reverse(),
    [news],
  );

  const filteredNews = useMemo(
    () => newsCycleFilter === 'all' ? news : news.filter((item) => item.cycle === newsCycleFilter),
    [news, newsCycleFilter],
  );

  const handleNav = (id) => {
    triggerHaptic();
    router.push(`/${id}`);
  };

  const openExternal = (url) => {
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  return (
    <div className="fullscreen-wizard">
      <div className="wizard-header-native">
        <h2>Новости DV</h2>
        <p>Хронология подтверждённых публикаций</p>
      </div>

      <div className="wizard-step-container fade-slide-up">
        <div className="native-list-group phase4-official-links" style={{ marginBottom: '24px' }}>
          <a className="native-list-item native-source-item" href="https://dvprogram.state.gov/" target="_blank" rel="noreferrer noopener">
            <span className="list-icon"><Icon name="globe" size={18} /></span>
            <span className="list-body"><strong>Entrant Status Check</strong><span>Проверить статус заявки</span></span>
            <span className="chevron" aria-hidden="true"><Icon name="arrow" size={16} /></span>
          </a>
          <a className="native-list-item native-source-item" href="https://travel.state.gov/content/travel/en/legal/visa-law0/visa-bulletin.html" target="_blank" rel="noreferrer noopener">
            <span className="list-icon"><Icon name="file" size={18} /></span>
            <span className="list-body"><strong>Visa Bulletin</strong><span>Очередь выдачи виз</span></span>
            <span className="chevron" aria-hidden="true"><Icon name="arrow" size={16} /></span>
          </a>
        </div>

        <div className="native-field phase4-news-filter">
          <span>Фильтр по циклам</span>
          <select
            className="native-select"
            value={newsCycleFilter}
            onChange={(event) => {
              triggerHaptic();
              setNewsCycleFilter(event.target.value);
            }}
          >
            <option value="all">Все циклы ({news.length})</option>
            {newsCycles.map((cycle) => <option key={cycle} value={cycle}>{cycle}</option>)}
          </select>
        </div>

        {filteredNews.length > 0 ? (
          <div className="native-news-list">
            {filteredNews.map((item) => (
              <article className="native-news-card" key={item.id}>
                <div className="news-card-header">
                  <span className="news-category-tag">{item.category} {item.cycle ? `· ${item.cycle}` : ''}</span>
                  <span className="news-date">
                    {item.published_at ? new Date(item.published_at).toLocaleDateString('ru-RU') : ''}
                  </span>
                </div>
                <h3 className="news-title">{item.title}</h3>
                <p className="news-summary">{item.summary}</p>
                <details className="news-details-native">
                  <summary>Читать подробнее <Icon name="arrow" size={14} /></summary>
                  {renderNewsBody(item.body)}
                </details>
                <div className="news-verification-footer">
                  <Icon name={item.last_verified_at ? 'check' : 'clock'} size={14} />
                  <span>
                    {item.last_verified_at
                      ? `Источник проверен · ${new Date(item.last_verified_at).toLocaleDateString('ru-RU')}`
                      : 'Дата проверки не указана'}
                  </span>
                  {item.source_url && (
                    <a href={item.source_url} target="_blank" rel="noreferrer noopener">
                      {item.source_name || 'Источник'} ↗
                    </a>
                  )}
                </div>
              </article>
            ))}
          </div>
        ) : (
          <div style={{ textAlign: 'center', padding: '40px 20px' }}>
            {loading ? <div className="native-spinner" aria-label="Загрузка публикаций" /> : <Icon name="news" size={28} />}
            <h3 style={{ fontSize: '15px', color: 'var(--muted)' }}>
              {loading ? 'Загрузка публикаций...' : 'Пока нет опубликованных новостей.'}
            </h3>
          </div>
        )}
      </div>

      <div className="bottom-action-bar">
        <button type="button" className="btn-secondary" onClick={() => handleNav('')}>На главную</button>
      </div>
    </div>
  );
}
