# PERPI Document Routing System

A separate React/TypeScript and NestJS application using the existing DRS schema. The original PHP application and source database remain independent. This environment is for agency IT Day and ongoing testing.

## Run locally

From the repository root, install dependencies with `npm ci` and use the root `.env` for the API and development web server.

```powershell
npm run dev
```

Open **http://localhost:5173**. To test from another device on the same network, set `DEV_LAN_ORIGIN` in `.env` to this computer's LAN URL, for example `http://192.168.1.20:5173`. Restart the dev command and open that exact URL on the other device. The localhost URLs continue to work. Development routing slips use the LAN URL for their QR codes when it is set.

For an existing XAMPP-based practice database, set `LOCAL_DATABASE_DIR` to its prepared MariaDB data directory and `DB_PORT=33307`. The dev command starts that database if needed and verifies its data directory before launching the API. The database stays running when the web and API stop. Leave `LOCAL_DATABASE_DIR` empty if you manage the database separately.

Use `npm run local:database` to start the default Windows practice database manually. For a MariaDB 10.11 development environment, use `docker compose up -d database`. Use one database launcher on port 33307. Follow the fresh-copy steps below for unpopulated environments. Existing copied credentials work, and separately generated showcase credentials are stored in the practice copy's ignored `.data/demo-accounts.json`.

## Prepare a fresh copy

1. Copy `.env.example` to `.env` and generate independent random session, database, and backup secrets. `BACKUP_KEY` is exactly 64 hexadecimal characters; save it securely with the recovery material.
2. Start an isolated target database. Set the source and target connection values. Never point both connections at the same database on the same server.
3. Run `npm run data:copy`. It refuses existing destinations, saves an AES-256-GCM encrypted source backup, and verifies all table definitions and row hashes.
4. Run `npm run platform:migrate`, then optionally `npm run demo:accounts`. These write only to the target and a separate platform schema.
5. Run `npm run dev`.

The runtime account cannot change schemas, physically delete legacy rows, or update/delete audit events. Only maintenance scripts use the target administrator credentials. Source credentials are not included in the Docker image.

## Checks

```powershell
npm run check
npm run test:integration
npm run test:e2e
npm run data:preservation
npm run data:recovery-check
npm run format:check
```

API and browser tests require the local app, isolated database, and showcase accounts. They add test records to the copy. `data:preservation` independently verifies that the source remains unchanged and every original record still exists unchanged in the target. `data:verify` performs an exact whole-database comparison and is intended before demo accounts or test transactions are added.

Recovery rehearsals create new recovery databases and restored file directories. They never overwrite an existing database. Reports and screenshots are under `.data/` and excluded from version control.

If the original XAMPP server is offline, `npm run data:preservation -- --offline-source` checks every original row against the encrypted baseline. Its report explicitly records that the live source was not rechecked.

## Code organization

- `apps/web`: existing DRS terminology, navigation, forms, print views, and responsive interface.
- `apps/api`: authentication, documents/routing, file approvals, reporting/metrics, and audit services.
- `packages/contracts`, `packages/ui`: shared types and interface components.
- `tools`: explicit data-copy, maintenance, verification, and recovery operations.
- `infrastructure`: AWS CDK deployment; `docs`: architecture, controls, and operating procedures.

Use domain names for modules and variables, camelCase for functions and variables, PascalCase for types/components, and kebab-case for folders. Format with `npm run format`. Legacy SQL column names remain unchanged.

## Data and integration boundaries

All original URLs and history are retained. The 1,079 externally linked documents are not downloaded or mirrored. Authorized edits affect only the isolated copy and record before/after audit events. Delete hides a record without deleting its stored record or history. New PDF versions supersede approvals and reopen completed records for approval.

PDF uploads support versioning, hash verification, freezing, and authenticated completion. Documenso is optional and disabled until its four environment settings are supplied. Provider signing requires a real configured service and signer email; local approval is not represented as a cryptographic or PNPKI signature.

The API contract is available at `/api/v1/openapi.json` to authenticated superadmins. AWS deployment, recovery, and governance responsibilities are described in `docs/operations.md` and `docs/controls.md`.
