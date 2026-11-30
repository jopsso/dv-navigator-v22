'use client';

import { useGlobal } from '../GlobalProvider';
import PassportReadinessChecker from '../components/PassportReadinessChecker';

export default function DocumentsPage() {
  const { session } = useGlobal();

  return (
    <div className="fullscreen-wizard service-workspace service-workspace--documents">
      <header className="wizard-header-native service-page-heading">
        <span className="section-label">DV NAVIGATOR · ДОКУМЕНТЫ</span>
        <h2>Проверка загранпаспорта</h2>
        <p>Срок действия, данные и предварительная готовность к следующему этапу</p>
      </header>
      <div className="wizard-step-container service-step-panel native-document-wrapper">
        <PassportReadinessChecker cycle="DV-2027" userId={session?.user?.id || ''}/>
      </div>
    </div>
  );
}
