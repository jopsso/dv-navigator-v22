-- Poll the alert dispatcher every minute. It sends messages only after
-- the Admin has published an official, manually verified DV-2027 registration_open state.
CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog;
CREATE EXTENSION IF NOT EXISTS pg_net;

GRANT USAGE ON SCHEMA cron TO postgres;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA cron TO postgres;

DO $$
DECLARE
  existing_job bigint;
BEGIN
  SELECT jobid
    INTO existing_job
    FROM cron.job
   WHERE jobname = 'dv-2027-registration-alert';

  IF existing_job IS NOT NULL THEN
    PERFORM cron.unschedule(existing_job);
  END IF;
END
$$;

SELECT cron.schedule(
  'dv-2027-registration-alert',
  '* * * * *',
  $job$
    SELECT net.http_post(
      url := (
        SELECT decrypted_secret
          FROM vault.decrypted_secrets
         WHERE name = 'dv_registration_alert_url'
      ),
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'Authorization', 'Bearer ' || (
          SELECT decrypted_secret
            FROM vault.decrypted_secrets
           WHERE name = 'dv_registration_alert_secret'
        )
      ),
      body := '{}'::jsonb,
      timeout_milliseconds := 25000
    );
  $job$
);
