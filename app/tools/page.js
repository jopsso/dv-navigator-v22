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
        <h2>Выберите нужную проверку</h2>
        <p>Инструменты DV Navigator</p>
      </div>
      <div className="native-list-group native-tools-list fade-slide-up">
        {toolItems.map((item) => (
          <div
            className="native-list-item native-tools-list-item"
            key={item.id}
            role="button"
            tabIndex={0}
            onClick={() => handleNav(item.id)}
            onKeyDown={(event) => handleCardKeyDown(event, item.id)}
          >
            <span className="list-icon"><Icon name={item.icon} size={20} /></span>
            <span className="list-body"><strong>{item.id === 'photo' ? 'Photo Checker' : item.title}</strong><span>{item.description}</span></span>
            <Icon name="arrow" size={16} className="chevron" />
          </div>
        ))}
      </div>
      <div className="native-info-box tools-hub-note">
        <p>Проверки носят информационный характер. Сверяйте результат с официальными инструкциями.</p>
      </div>
    </div>
  );
}
