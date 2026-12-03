'use client';

import { useGlobal } from '../GlobalProvider';
import DvAssistantPanel from '../components/DvAssistantPanel';

export default function AssistantPage() {
  const { session, aiQuotaSnapshot, setAiQuotaSnapshot } = useGlobal();

  return (
    <div className="fullscreen-wizard service-workspace service-workspace--assistant">
      <div className="native-assistant-wrapper native-assistant-wrapper--edge-to-edge">
        <DvAssistantPanel
          session={session}
          cycle="DV-2027"
          quotaSnapshot={aiQuotaSnapshot}
          onQuotaUpdate={setAiQuotaSnapshot}
        />
      </div>
    </div>
  );
}
