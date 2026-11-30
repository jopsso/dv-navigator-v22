'use client';

import { useRouter } from 'next/navigation';
import { Icon } from '../components/AppUi';
import { triggerHaptic } from '../GlobalProvider';

const toolItems = [
  { id: 'eligibility', title: 'Допуск', description: 'Анализ страны', icon: 'check' },
  { id: 'photo', title: 'Фотография', description: 'Проверка файла', icon: 'camera' },
  { id: 'documents', title: 'Документы', description: 'Форматы и сбор', icon: 'folder' },
  { id: 'assistant', title: 'Помощник', description: 'Умный AI-чат', icon: 'spark' },
  { id: 'news', title: 'Новости DV', description: 'Публикации', icon: 'news' },
  { id: 'preparation', title: 'План', description: 'Базовые шаги', icon: 'clipboard' },
];

export default function ToolsPage() {
  const router = useRouter();

  const handleNav = (id) => {
    triggerHaptic();
    router.push(`/${id}`);
  };

  const handleCardKeyDown = (event, id) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      handleNav(id);
    }
  };

  return (
    <div className="fullscreen-wizard">
      <div className="wizard-header-native">
        <h2>Инструменты</h2>
        <p>Базовые проверки DV Navigator</p>
      </div>
      <div className="bento-grid fade-slide-up">
        {toolItems.map((item) => (
          <div
            className="bento-item"
            key={item.id}
            role="link"
            tabIndex={0}
            onClick={() => handleNav(item.id)}
            onKeyDown={(event) => handleCardKeyDown(event, item.id)}
          >
            <div className="bento-icon">
              <Icon name={item.icon} size={20} />
            </div>
            <strong>{item.title}</strong>
            <p className="bento-desc">{item.description}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
