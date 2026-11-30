'use client';

import { useRouter } from 'next/navigation';
import { useGlobal, triggerHaptic } from '../GlobalProvider';
import DocumentReadinessChecker from '../components/DocumentReadinessChecker';
import { Icon } from '../components/AppUi';

export default function DocumentsPage() {
  const router = useRouter();
  const { session } = useGlobal();

  const handleNav = (id) => {
    triggerHaptic();
    router.push(`/${id}`);
  };

  return (
    <div className="fullscreen-wizard">
      <div className="wizard-header-native">
        <h2>Проверка и подготовка документов</h2>
        <p>Проверка форматов и личный список подготовки</p>
      </div>
      <div className="wizard-step-container fade-slide-up">
        <div className="native-info-box privacy">
          <Icon name="lock" size={24} />
          <p>Ведите личный список документов. Содержимое паспортов и свидетельств никуда не загружается.</p>
        </div>
        <div className="native-document-wrapper">
          <DocumentReadinessChecker cycle="DV-2027" userId={session?.user?.id || ''} />
        </div>
      </div>
      <div className="bottom-action-bar">
        <button type="button" className="btn-secondary" onClick={() => handleNav('')}>На главную</button>
        <button type="button" className="btn-primary" onClick={() => handleNav('assistant')}>Спросить AI</button>
      </div>
    </div>
  );
}
