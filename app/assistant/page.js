'use client';

import { useRouter } from 'next/navigation';
import { useGlobal, triggerHaptic } from '../GlobalProvider';
import DvAssistantPanel from '../components/DvAssistantPanel';

export default function AssistantPage() {
  const router = useRouter();
  const { session, setAiQuotaSnapshot } = useGlobal();

  const handleNav = (id) => {
    triggerHaptic();
    router.push(`/${id}`);
  };

  return (
    <div className="fullscreen-wizard">
      <div className="wizard-header-native">
        <h2>AI-помощник</h2>
        <p>Ответы на базе официальных инструкций DV</p>
      </div>
      <div className="native-assistant-wrapper fade-slide-up">
        <DvAssistantPanel
          session={session}
          cycle="DV-2027"
          onQuotaUpdate={setAiQuotaSnapshot}
        />
      </div>
      <div className="bottom-action-bar">
        <button type="button" className="btn-secondary" onClick={() => handleNav('')}>На главную</button>
        <button type="button" className="btn-primary" onClick={() => handleNav('tools')}>Инструменты</button>
      </div>
    </div>
  );
}
