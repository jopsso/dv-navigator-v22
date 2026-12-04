-- DV-2027 Telegram registration-start notifications.
-- The schema changes were applied to the linked Supabase project with this migration version.
ALTER TABLE public.user_profiles
  ADD COLUMN IF NOT EXISTS dv_alerts_enabled boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS public.dv_cycle_alert_deliveries (
  cycle text NOT NULL CHECK (cycle ~ '^DV-[0-9]{4}$'),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  telegram_id text NOT NULL,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'sending', 'sent', 'failed')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0 AND attempts <= 10),
  claimed_at timestamptz,
  sent_at timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (cycle, user_id)
);

CREATE INDEX IF NOT EXISTS dv_cycle_alert_deliveries_status_idx
  ON public.dv_cycle_alert_deliveries (cycle, status, updated_at);

ALTER TABLE public.dv_cycle_alert_deliveries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.dv_cycle_alert_deliveries FROM anon, authenticated;
GRANT ALL ON TABLE public.dv_cycle_alert_deliveries TO service_role;
