// Mirrors the emulators block in firebase.json, the local_db service in
// docker-compose.yaml, and the emulator connection in app/web/src/lib/firebase.ts.
export const LOCAL_PROJECT_ID = 'demo-bookbingo';

export const FUNCTIONS_REGION = 'northamerica-northeast1';

export const AUTH_EMULATOR_URL = 'http://127.0.0.1:9099';

export const FUNCTIONS_EMULATOR_URL = 'http://127.0.0.1:5001';

export const LOCAL_DB_ADMIN_URL =
  'postgres://postgres:postgres@localhost:5423/bookbingo_local?sslmode=disable';

export const LOCAL_DB_APP_PASSWORD = 'local';

export const LOCAL_DB_APP_URL = `postgres://bookbingo_app:${LOCAL_DB_APP_PASSWORD}@127.0.0.1:5423/bookbingo_local`;
