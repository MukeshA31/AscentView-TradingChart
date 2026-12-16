# 15 — Secure Vault Upload & Nginx Configuration

## Root Cause of Previous 413 Error
- `d:\Downloads\Trading Brain Vault.zip` is **55,399,183 bytes (~52.8 MB)**.
- Default Nginx `client_max_body_size` (1 MB) rejected base64 JSON uploads with `413 Request Entity Too Large`.

## Implemented Solution
- **Nginx (`deploy/nginx/default.conf` & `infra/nginx/nginx.conf`)**:
  - Kept normal `/api/` routes at default `client_max_body_size`.
  - Added a dedicated `location = /api/v1/ascent-ai/vault/upload` block with `client_max_body_size 100m;`, `proxy_request_buffering off;`, `proxy_read_timeout 120s;`, `proxy_send_timeout 120s;`.
- **Server (`apps/server/src/modules/ascent-ai/ascent-ai.router.ts`)**:
  - Added streaming `POST /api/v1/ascent-ai/vault/upload` accepting raw `application/zip` or `multipart/form-data`, enforcing `100 MB` max compressed size (`413`), validating ZIP `PK` magic bytes (`400`), writing to a temporary file in `os.tmpdir()` with guaranteed `finally` cleanup, and enforcing ZIP bomb / path traversal checks inside `readSafeZipEntries`.
  - Restricted `zipPath` on `POST /api/v1/ascent-ai/vault/ingest` to `admin` role and approved directories (`/tmp/`, `d:\downloads\`).
