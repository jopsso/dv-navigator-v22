'use client';

import './assistant.css';
import { useGlobal } from '../GlobalProvider';
import DvAssistantPanel from '../components/DvAssistantPanel';
import { ACTIVE_PROGRAM_CYCLE } from '../../lib/dv-program-cycle.mjs';

export default function AssistantPage() {
  const { session, aiQuotaSnapshot, setAiQuotaSnapshot } = useGlobal();

  return (
    <div className="fullscreen-wizard service-workspace service-workspace--assistant">
      <div className="native-assistant-wrapper native-assistant-wrapper--edge-to-edge">
        <DvAssistantPanel
          session={session}
          cycle={ACTIVE_PROGRAM_CYCLE}
          quotaSnapshot={aiQuotaSnapshot}
          onQuotaUpdate={setAiQuotaSnapshot}
        />
      </div>
    </div>
  );
}
