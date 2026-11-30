'use client';

import { useRouter } from 'next/navigation';
import { Icon } from '../components/AppUi';
import { triggerHaptic } from '../GlobalProvider';

const serviceItems = [
  {
    id: 'eligibility',
    title: 'Допуск к лотерее',
    description: 'Оценка страны и квалификации',
    icon: 'check',
    tone: 'eligibility',
  },
  {
    id: 'photo',
    title: 'Photo Checker',
    description: 'AI-анализ и техническая проверка фото',
    icon: 'camera',
    tone: 'photo',
  },
  {
    id: 'documents',
    title: 'Проверка загранпаспорта',
    description: 'Срок действия, данные и готовность к интервью',
    icon: 'folder',
    tone: 'documents',
  },
  {
    id: 'assistant',
    title: 'AI-помощник',
    description: 'Ответы на сложные вопросы',
    icon: 'spark',
    tone: 'assistant',
  },
  {
    id: 'news',
    title: 'Новости программы',
    description: 'Официальные публикации',
    icon: 'news',
    tone: 'news',
  },
];

export default function ToolsPage() {
  const router = useRouter();

  const handleNav = (id) => {
    triggerHaptic();
    router.push(`/${id}`);
  };

  return (
    <div className="fullscreen-wizard tools-page">
      <header className="wizard-header-native fade-slide-up">
        <h2>Сервисы</h2>
        <p>Все проверки для подготовки к DV</p>
      </header>

      <section className="wizard-step-container tools-service-content fade-slide-up" aria-label="Сервисы DV">
        <div className="native-list-group tools-service-list">
          {serviceItems.map((item) => (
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
              <span className="list-body">
                <strong>{item.title}</strong>
                <span>{item.description}</span>
              </span>
              <Icon name="arrow" size={16} className="chevron" />
            </button>
          ))}
        </div>

        <p className="tools-service-note">
          Проверки носят информационный характер. Сверяйте результаты с официальными инструкциями Госдепартамента США.
        </p>
      </section>
    </div>
  );
}
