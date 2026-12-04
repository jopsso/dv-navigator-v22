'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Icon } from '../components/AppUi';
import { readDocumentVaultProfile, subscribeDocumentVault } from '../../lib/document-vault.mjs';
import { useGlobal, triggerHaptic } from '../GlobalProvider';
import { supabase } from '../../lib/supabase';
import './tools-page.css';

const serviceGroups = [
  {
    id: 'checks',
    title: 'ПРОВЕРКИ И ПОДГОТОВКА',
    items: [
      {
        id: 'eligibility',
        title: 'Проверка допуска',
        description: 'Оценка страны рождения и образования',
        icon: 'check',
        tone: 'eligibility',
        statusKey: 'eligibility',
      },
      {
        id: 'photo',
        title: 'Проверка фото',
        description: 'AI-анализ лица, позы, фона и подготовка JPEG 600×600',
        icon: 'camera',
        tone: 'photo',
        statusKey: 'photo',
      },
      {
        id: 'documents',
        title: 'Документы',
        description: 'Личные данные для заявки и трекер документов после отбора',
        icon: 'folder',
        tone: 'documents',
        statusKey: 'documents',
      },
    ],
  },
  {
    id: 'support',
    title: 'ПОМОЩЬ И ОБНОВЛЕНИЯ',
    items: [
      {
        id: 'assistant',
        title: 'AI-помощник',
        description: 'Ответы на сложные вопросы по правилам DV',
        icon: 'spark',
        tone: 'assistant',
      },
      {
        id: 'news',
        title: 'Новости программы',
        description: 'Официальные публикации и сроки регистрации',
        icon: 'news',
        tone: 'news',
      },
    ],
  },
];

function getEligibilityIndicator(record) {
  if (!record) return null;
  if (record.overall_status === 'pass') return { label: 'Пройдено', tone: 'success' };
  if (record.overall_status === 'fail') return { label: 'Не подтверждено', tone: 'danger' };
  return { label: 'Есть замечания', tone: 'warning' };
}

function getDocumentVaultIndicator(profile) {
  if (!profile) return null;
  const checkedCount = profile.originalChecks.filter(Boolean).length + profile.afterSelectionChecks.filter(Boolean).length;
  if (checkedCount === 0) return null;
  if (checkedCount === 12) return { label: 'Готово', tone: 'success' };
  return { label: 'В процессе', tone: 'neutral' };
}

export default function ToolsPage() {
  const router = useRouter();
  const { session } = useGlobal();
  const [eligibilityStatus, setEligibilityStatus] = useState(null);
  const [documentsStatus, setDocumentsStatus] = useState(null);

  useEffect(() => {
    const userId = session?.user?.id;
    setEligibilityStatus(null);
    if (!userId) return undefined;

    let active = true;
    if (supabase) {
      supabase
        .from('user_eligibility_checks')
        .select('overall_status,created_at')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(1)
        .then(({ data, error }) => {
          if (!active) return;
          setEligibilityStatus(error ? null : getEligibilityIndicator(data?.[0] || null));
        })
        .catch(() => {
          if (active) setEligibilityStatus(null);
        });
    }

    return () => {
      active = false;
    };
  }, [session?.user?.id]);

  useEffect(() => {
    const syncDocumentVault = profile => setDocumentsStatus(getDocumentVaultIndicator(profile));
    syncDocumentVault(readDocumentVaultProfile());
    return subscribeDocumentVault(syncDocumentVault);
  }, []);

  const statusByKey = {
    eligibility: eligibilityStatus,
    documents: documentsStatus,
    // Photo analysis is currently session-only; do not imply a saved result exists.
    photo: null,
  };

  const handleNav = (id) => {
    triggerHaptic();
    router.push('/' + id);
  };

  return (
    <div className="fullscreen-wizard tools-page">
      <header className="wizard-header-native fade-slide-up tools-service-header">
        <h2 className="t-display">Сервисы</h2>
        <p className="t-sub">Инструменты и проверки для подготовки к DV</p>
      </header>

      <div className="wizard-step-container tools-service-content fade-slide-up">
        {serviceGroups.map((group) => (
          <section className="tools-service-section" aria-labelledby={'tools-group-' + group.id} key={group.id}>
            <h3 className="tools-service-group-title t-overline" id={'tools-group-' + group.id}>{group.title}</h3>
            <div className="native-list-group tools-service-list">
              {group.items.map((item) => {
                const status = item.statusKey ? statusByKey[item.statusKey] : null;
                return (
                  <button
                    type="button"
                    className="native-list-item tools-service-item"
                    key={item.id}
                    onClick={() => handleNav(item.id)}
                  >
                    <span
                      className={`list-icon tools-service-icon tools-service-icon--${item.tone}`}
                      aria-hidden="true"
                    >
                      <Icon name={item.icon} size={20} />
                    </span>
                    <span className="list-body tools-service-copy">
                      <span className="tools-service-heading-row">
                        <strong className="t-title-sm">{item.title}</strong>
                        {status && (
                          <span className={'tools-service-status t-badge tools-service-status--' + status.tone}>
                            {status.label}
                          </span>
                        )}
                      </span>
                      <span className="tools-service-description t-sub">{item.description}</span>
                    </span>
                    <span className="tools-service-chevron" aria-hidden="true">
                      <Icon name="chevron-right" size={14} />
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        ))}

        <p className="tools-service-note">
          Проверки носят информационный характер. Сверьте результаты с официальными инструкциями Госдепартамента США.
        </p>
      </div>
    </div>
  );
}
