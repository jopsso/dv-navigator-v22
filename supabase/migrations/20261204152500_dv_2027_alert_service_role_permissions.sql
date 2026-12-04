-- Minimum privileges required by the server-side DV-2027 Telegram alert dispatcher.
-- The dispatcher reads only the published program status and only updates the
-- two subscription fields that it owns after one-time notification delivery.

GRANT SELECT ON TABLE public.dv_programs TO service_role;
GRANT UPDATE (dv_alerts_enabled, updated_at) ON TABLE public.user_profiles TO service_role;
