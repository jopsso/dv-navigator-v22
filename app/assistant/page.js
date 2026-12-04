'use client';

import { useGlobal } from '../GlobalProvider';
import DvAssistantPanel from '../components/DvAssistantPanel';

export default function AssistantPage() {
  const { session, aiQuotaSnapshot, setAiQuotaSnapshot, selectedCycle, setSelectedCycle } = useGlobal();

  return (
    <div className="fullscreen-wizard service-workspace service-workspace--assistant">
      <div className="native-assistant-wrapper native-assistant-wrapper--edge-to-edge">
        <DvAssistantPanel
          session={session}
          cycle={selectedCycle}
          selectedCycle={selectedCycle}
          onCycleChange={setSelectedCycle}
          quotaSnapshot={aiQuotaSnapshot}
          onQuotaUpdate={setAiQuotaSnapshot}
        />
      </div>
    </div>
  );
}
