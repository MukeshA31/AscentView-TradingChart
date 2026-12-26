-- Run once when upgrading an installation with the original seeded admin.
\set ON_ERROR_STOP on
BEGIN;
UPDATE users SET account_status = 'suspended', password_hash = '', admin_role = NULL,
  admin_permissions = '[]', admin_entitlement_override = false, updated_at = now()
  WHERE lower(email) = 'admin@ascentview.io';
UPDATE device_sessions SET status = 'revoked', revoked_at = now(),
  revocation_reason = 'legacy_admin_retired'
  WHERE user_id IN (SELECT id FROM users WHERE lower(email) = 'admin@ascentview.io')
    AND status = 'active';
UPDATE refresh_tokens SET revoked = true
  WHERE session_id IN (SELECT s.id FROM device_sessions s JOIN users u ON u.id = s.user_id
    WHERE lower(u.email) = 'admin@ascentview.io');
COMMIT;
