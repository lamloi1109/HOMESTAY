import { copyFile, cp } from 'node:fs/promises';
await copyFile(new URL('../src/db/baseline.sql', import.meta.url), new URL('../dist/db/baseline.sql', import.meta.url));
// Numbered migrations after the baseline ship next to migrate.js.
await cp(new URL('../src/db/migrations/', import.meta.url), new URL('../dist/db/migrations/', import.meta.url), { recursive: true });
