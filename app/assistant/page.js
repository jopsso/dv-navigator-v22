'use client';

import { useGlobal } from '../GlobalProvider';
import DvAssistantPanel from '../components/DvAssistantPanel';

export default function AssistantPage() {
  const { session, setAiQuotaSnapshot } = useGlobal();

  return (
    <div className="fullscreen-wizard service-workspace service-workspace--assistant">
      <header className="wizard-header-native service-page-heading fade-slide-up">
        <h2>AI-помощник</h2>
        <p>Ответы с опорой на официальные инструкции DV</p>
      </header>
      <div className="native-assistant-wrapper native-assistant-wrapper--edge-to-edge fade-slide-up">
        <DvAssistantPanel
          session={session}
          cycle="DV-2027"
          onQuotaUpdate={setAiQuotaSnapshot}
        />
      </div>
    </div>
  );
}
