-- Stop the API first. Its in-memory user cache must reload after promotion.
\set ON_ERROR_STOP on
BEGIN;
LOCK TABLE users IN SHARE ROW EXCLUSIVE MODE;
SELECT set_config('bootstrap.email', lower(trim(:'email')), true) AS target \gset
DO $$
DECLARE
  target_id uuid;
BEGIN
  IF EXISTS (SELECT FROM users WHERE admin_role IS NOT NULL) THEN
    RAISE EXCEPTION 'An administrator already exists';
  END IF;
  SELECT id INTO STRICT target_id FROM users
    WHERE lower(email) = current_setting('bootstrap.email')
      AND email_verified AND account_status = 'active' AND password_hash <> '';
  UPDATE refresh_tokens SET revoked = true
    WHERE session_id IN (SELECT id FROM device_sessions WHERE user_id = target_id);
  UPDATE device_sessions SET status = 'revoked', revoked_at = now(),
    revocation_reason = 'admin_bootstrap'
    WHERE user_id = target_id AND status = 'active';
  UPDATE users SET admin_role = 'SUPER_ADMIN', admin_entitlement_override = true,
    updated_at = now() WHERE id = target_id;
EXCEPTION
  WHEN NO_DATA_FOUND THEN
    RAISE EXCEPTION 'No verified, active password account matches this email';
END $$;
COMMIT;
