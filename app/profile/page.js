'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useGlobal, triggerHaptic } from '../GlobalProvider';
import { supabase, supabaseConfigured } from '../../lib/supabase';
import { signInWithTelegram } from '../../lib/telegram-auth';
import { useChecklistProgress } from '../hooks/use-checklist-progress';
import { buildPreparationJourney } from '../../lib/dv-journey.mjs';
import { Icon } from '../components/AppUi';

const PROFILE_TASKS = [
  { id: 'eligibility', title: 'Проверить предварительное соответствие', detail: 'Страна допуска, образование и условия выбранного цикла DV', tag: 'Старт' },
  { id: 'passport', title: 'Сверить паспортные требования', detail: 'Проверить правила и исключения для нужного цикла DV', tag: 'Документы' },
  { id: 'documents', title: 'Собрать и сверить supporting documents', detail: 'Документы заявителя и семьи, переводы и требования страны', tag: 'Документы' },
  { id: 'photo', title: 'Подготовить фотографию', detail: 'Формат, разрешение, фон и кадрирование', tag: 'Фото' },
  { id: 'family', title: 'Подготовить сведения о семье', detail: 'Супруг или супруга и дети, если применимо', tag: 'Данные' },
  { id: 'official', title: 'Сверить официальные инструкции', detail: 'Проверить актуальные условия перед отправкой заявки', tag: 'Финальный шаг' },
];

function NativeSpinner({ text }) {
  return (
    <div className="loading-view fade-scale-in">
      <div className="native-spinner" />
      {text && <span>{text}</span>}
    </div>
  );
}

export default function ProfilePage() {
  const router = useRouter();
  const {
    session,
    telegramUser,
    displayName,
    setDisplayName,
    isAdmin,
    hasWinnerPlusAccess,
    hasPremiumAccess,
    premiumEntitlements,
    accessLoading,
    aiQuotaSnapshot,
  } = useGlobal();

  const preparationChecklist = useChecklistProgress();
  const checkedTasks = preparationChecklist.checkedIds;
  const setCheckedTasks = preparationChecklist.replace;

  const [loading, setLoading] = useState(false);
  const [authMessage, setAuthMessage] = useState('');
  const [readerScale, setReaderScale] = useState(1);
  const [eligibilityHistory, setEligibilityHistory] = useState([]);

  const greeting = displayName?.trim()
    || session?.user?.user_metadata?.name
    || telegramUser?.first_name
    || 'друг';

  useEffect(() => {
    try {
      const stored = Number(window.localStorage.getItem('dv-navigator-reader-scale'));
      if (Number.isFinite(stored) && stored >= 0.9 && stored <= 1.25) {
        setReaderScale(stored);
      }
    } catch {
      // Local settings are optional; defaults remain usable.
    }
  }, []);

  useEffect(() => {
    if (!supabase || !session?.user?.id) {
      setCheckedTasks([]);
      setEligibilityHistory([]);
      return undefined;
    }

    let active = true;
    const userId = session.user.id;

    Promise.all([
      supabase.from('user_checklist_items')
        .select('task_key')
        .eq('user_id', userId)
        .eq('cycle', 'current'),
      supabase.from('user_eligibility_checks')
        .select('cycle,overall_status,result,created_at')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(1),
    ]).then(([checklistResult, historyResult]) => {
      if (!active) return;
      if (!checklistResult.error) {
        setCheckedTasks((checklistResult.data || []).map((item) => item.task_key));
      }
      if (!historyResult.error) setEligibilityHistory(historyResult.data || []);
    }).catch(() => {
      if (active) setAuthMessage('Не удалось загрузить часть данных профиля.');
    });

    return () => {
      active = false;
    };
  }, [session?.user?.id, setCheckedTasks]);

  const personalJourney = useMemo(
    () => buildPreparationJourney(PROFILE_TASKS, checkedTasks, eligibilityHistory[0], 'DV-2027'),
    [checkedTasks, eligibilityHistory],
  );

  const latestEntitlementExpiry = premiumEntitlements
    .filter((item) => item.expires_at && new Date(item.expires_at).getTime() > Date.now())
    .sort((a, b) => new Date(b.expires_at) - new Date(a.expires_at))[0]?.expires_at;

  function adjustReaderScale(delta) {
    triggerHaptic();
    const next = Math.min(1.25, Math.max(0.9, Number((readerScale + delta).toFixed(2))));
    setReaderScale(next);
    try {
      window.localStorage.setItem('dv-navigator-reader-scale', String(next));
    } catch {
      // Keep the preference for this session even when storage is blocked.
    }
  }

  async function loginWithTelegram() {
    triggerHaptic();
    if (!supabase) {
      setAuthMessage('Supabase не подключён.');
      return;
    }

    setLoading(true);
    setAuthMessage('');
    try {
      const result = await signInWithTelegram(supabase);
      if (!result.ok) {
        setAuthMessage(result.error || 'Не удалось войти через Telegram.');
        return;
      }
      setAuthMessage('Вход через Telegram выполнен.');
    } catch (error) {
      setAuthMessage(error?.message || 'Ошибка входа через Telegram.');
    } finally {
      setLoading(false);
    }
  }

  async function saveProfile(event) {
    event.preventDefault();
    triggerHaptic();
    if (!supabase || !session?.user?.id) return;

    setLoading(true);
    setAuthMessage('');
    try {
      const { error } = await supabase.from('user_profiles').upsert({
        id: session.user.id,
        display_name: displayName.trim().slice(0, 80),
        updated_at: new Date().toISOString(),
      });
      setAuthMessage(error ? 'Ошибка: ' + error.message : 'Имя сохранено.');
    } catch (error) {
      setAuthMessage('Ошибка: ' + (error?.message || 'не удалось сохранить имя.'));
    } finally {
      setLoading(false);
    }
  }

  async function signOut() {
    triggerHaptic();
    if (supabase) {
      const { error } = await supabase.auth.signOut();
      if (error) {
        setAuthMessage('Не удалось выйти: ' + error.message);
        return;
      }
    }
    setAuthMessage('Вы вышли из аккаунта.');
    router.push('/');
  }

  const handleNav = (id) => {
    triggerHaptic();
    router.push(id ? '/' + id : '/');
  };

  return (
    <div className="native-profile-page" style={{ '--reader-scale': readerScale }}>
      <div className="wizard-header-native fade-slide-up">
        <h2>Мой профиль</h2>
      </div>

      <div className="native-profile-content wizard-step-container fade-slide-up" style={{ animationDelay: '0.05s' }}>
        <section className="native-profile-section" aria-label="Аккаунт">
          <div className="native-profile-section-label">АККАУНТ</div>
          <div className="native-list-group native-profile-identity-group">
            {session ? (
              <div className="native-list-item profile-identity">
                <div className="profile-avatar-large">
                  {greeting.slice(0, 1).toUpperCase()}
                </div>
                <div className="profile-info">
                  <strong>{displayName || greeting}</strong>
                  <span>{telegramUser?.username ? '@' + telegramUser.username : 'Аккаунт Telegram подключён'}</span>
                </div>
              </div>
            ) : (
              <button
                type="button"
                className="native-list-item native-profile-login"
                onClick={loginWithTelegram}
                disabled={loading || !supabaseConfigured}
              >
                <span className="list-icon native-profile-icon native-profile-icon-blue">
                  <Icon name="user" size={19} />
                </span>
                <span className="list-body">
                  <strong>{loading ? 'Подключаем аккаунт…' : 'Войти через Telegram'}</strong>
                  <span>Синхронизация прогресса и личных данных</span>
                </span>
                <Icon name="arrow" size={16} className="chevron" />
              </button>
            )}
          </div>
          {!session && authMessage && (
            <p className="native-profile-message" role="status">{authMessage}</p>
          )}
        </section>

        {session && (
          <section className="native-profile-section" aria-label="Личные данные">
            <div className="native-profile-section-label">ЛИЧНЫЕ ДАННЫЕ</div>
            <div className="native-list-group native-profile-name-group">
              <form className="native-profile-name-form" onSubmit={saveProfile}>
                <label className="native-field" htmlFor="profile-display-name-native">
                  <span>Отображаемое имя</span>
                  <input
                    id="profile-display-name-native"
                    className="native-input"
                    value={displayName}
                    onChange={(event) => setDisplayName(event.target.value.slice(0, 80))}
                    placeholder="Как к вам обращаться"
                    maxLength={80}
                  />
                </label>
                <button type="submit" className="btn-primary" disabled={loading}>
                  {loading ? <NativeSpinner text="Сохраняем…" /> : 'Сохранить имя'}
                </button>
              </form>
              {authMessage && <p className="native-profile-message" role="status">{authMessage}</p>}
            </div>
          </section>
        )}

        {session && (
          <section className="native-profile-section" aria-label="Персональный маршрут">
            <div className="native-profile-section-label">МОЙ МАРШРУТ</div>
            <div className="native-list-group">
              <button type="button" className="native-list-item native-profile-journey" onClick={() => handleNav('preparation')}>
                <span className="list-icon native-profile-icon native-profile-icon-blue">
                  <Icon name="clipboard" size={19} />
                </span>
                <span className="list-body">
                  <strong>{personalJourney.title || 'Персональный маршрут'}</strong>
                  <span>{personalJourney.stageTitle || 'Подготовка'} · {personalJourney.completed} из {personalJourney.total} шагов</span>
                  <span
                    className="native-profile-progress"
                    role="progressbar"
                    aria-label="Прогресс маршрута"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={personalJourney.progress}
                  >
                    <span style={{ width: String(personalJourney.progress) + '%' }} />
                  </span>
                </span>
                <Icon name="arrow" size={16} className="chevron" />
              </button>
            </div>
          </section>
        )}

        <section className="native-profile-section" aria-label="Подписки и лимиты">
          <div className="native-profile-section-label">ПОДПИСКИ И ЛИМИТЫ</div>
          <div className="native-list-group">
            <button type="button" className="native-list-item" onClick={() => handleNav('premium')}>
              <span className="list-icon native-profile-icon native-profile-icon-blue">
                <Icon name="shield" size={19} />
              </span>
              <span className="list-body">
                <strong>Уровень доступа</strong>
                <span>{accessLoading ? 'Проверяем доступ…' : isAdmin ? 'ADMIN' : hasWinnerPlusAccess ? 'WINNER PLUS' : hasPremiumAccess ? 'PREMIUM' : 'FREE'}</span>
                {latestEntitlementExpiry && <span>Действует до {new Date(latestEntitlementExpiry).toLocaleDateString('ru-RU')}</span>}
              </span>
              <Icon name="arrow" size={16} className="chevron" />
            </button>
            <button type="button" className="native-list-item" onClick={() => handleNav('assistant')}>
              <span className="list-icon native-profile-icon native-profile-icon-blue">
                <Icon name="spark" size={19} />
              </span>
              <span className="list-body">
                <strong>Квота AI-помощника</strong>
                <span>{session && Number.isFinite(aiQuotaSnapshot?.remaining) ? aiQuotaSnapshot.remaining + ' вопросов осталось по последнему ответу' : 'До 15 вопросов в сутки'}</span>
              </span>
              <Icon name="arrow" size={16} className="chevron" />
            </button>
          </div>
        </section>

        <section className="native-profile-section" aria-label="Настройки приложения">
          <div className="native-profile-section-label">НАСТРОЙКИ ПРИЛОЖЕНИЯ</div>
          <div className="native-list-group">
            <div className="native-list-item native-profile-reader-row">
              <span className="list-icon native-profile-icon native-profile-icon-blue">
                <Icon name="book" size={19} />
              </span>
              <span className="list-body">
                <strong>Размер текста в библиотеке</strong>
                <span>Настройка сохраняется на этом устройстве</span>
                <span className="reader-setting-controls compact">
                  <button type="button" onClick={() => adjustReaderScale(-0.1)} disabled={readerScale <= 0.9} aria-label="Уменьшить размер текста">A−</button>
                  <span>{Math.round(readerScale * 100)}%</span>
                  <button type="button" onClick={() => adjustReaderScale(0.1)} disabled={readerScale >= 1.25} aria-label="Увеличить размер текста">A+</button>
                  <button
                    type="button"
                    className="reader-reset"
                    onClick={() => {
                      triggerHaptic();
                      setReaderScale(1);
                      try { window.localStorage.setItem('dv-navigator-reader-scale', '1'); } catch {}
                    }}
                  >
                    Сбросить
                  </button>
                </span>
              </span>
            </div>
          </div>
        </section>

        {!accessLoading && isAdmin && (
          <section className="native-profile-section" aria-label="Администрирование">
            <div className="native-profile-section-label">АДМИНИСТРИРОВАНИЕ</div>
            <div className="native-list-group native-profile-admin">
              <a className="native-list-item" href="/admin">
                <span className="list-icon native-profile-icon native-profile-icon-blue"><Icon name="settings" size={19} /></span>
                <span className="list-body">
                  <strong>Администрирование</strong>
                  <span>Редакция, программа DV и управление доступом</span>
                </span>
                <Icon name="arrow" size={16} className="chevron" />
              </a>
              <a className="native-list-item" href="/admin/payments">
                <span className="list-icon native-profile-icon native-profile-icon-gold"><Icon name="file" size={19} /></span>
                <span className="list-body">
                  <strong>Управление платежами</strong>
                  <span>Административная панель заказов</span>
                </span>
                <Icon name="arrow" size={16} className="chevron" />
              </a>
            </div>
          </section>
        )}

        <section className="native-profile-section" aria-label="Поддержка и информация">
          <div className="native-profile-section-label">ПОДДЕРЖКА И ИНФОРМАЦИЯ</div>
          <div className="native-list-group">
            <a className="native-list-item" href="/privacy" target="_blank" rel="noreferrer">
              <span className="list-icon native-profile-icon native-profile-icon-neutral"><Icon name="shield" size={19} /></span>
              <span className="list-body">
                <strong>Политика конфиденциальности</strong>
                <span>Как обрабатываются данные</span>
              </span>
              <Icon name="arrow" size={16} className="chevron" />
            </a>
            <a className="native-list-item" href="/terms" target="_blank" rel="noreferrer">
              <span className="list-icon native-profile-icon native-profile-icon-neutral"><Icon name="file" size={19} /></span>
              <span className="list-body">
                <strong>Условия использования</strong>
                <span>Правила работы с сервисом</span>
              </span>
              <Icon name="arrow" size={16} className="chevron" />
            </a>
            <a className="native-list-item" href="https://t.me/dvn_support" target="_blank" rel="noreferrer">
              <span className="list-icon native-profile-icon native-profile-icon-neutral"><Icon name="user" size={19} /></span>
              <span className="list-body">
                <strong>Запрос на удаление аккаунта</strong>
                <span>Обратитесь в поддержку для ручной обработки</span>
              </span>
              <Icon name="arrow" size={16} className="chevron" />
            </a>
          </div>
        </section>

        {session && (
          <section className="native-profile-section" aria-label="Выход из аккаунта">
            <div className="native-list-group native-profile-signout-group">
              <button type="button" className="native-list-item native-profile-signout" onClick={signOut} disabled={loading}>
                <strong>Выйти из аккаунта</strong>
              </button>
            </div>
          </section>
        )}

        <p className="native-profile-disclaimer">
          DV Navigator — независимый информационный сервис, не являющийся государственным ресурсом.
        </p>
      </div>
    </div>
  );
}
