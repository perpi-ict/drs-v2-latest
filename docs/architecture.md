# Architecture and decisions

## Application

React/Vite renders the browser interface. NestJS owns authentication, permissions, writes, and file delivery. A single AWS image serves the built frontend and API on one origin. Local development uses Vite's `/api` proxy. No database credentials are sent to the browser.

TypeORM is used for parameterized queries and transactions against explicit legacy fields. Synchronization, automatic migrations, and schema dropping are disabled. The API checks the platform schema version and fails startup if maintenance has not prepared it. Legacy column lengths, nulls, character sets, IDs, JSON strings, and timestamps are retained.

`perpi_drs_platform` contains sessions, throttling counters, idempotency receipts, document revisions, logical deletion, and audit events. A source-row lock serializes a document's transaction, and an integer revision rejects stale changes. Status, legacy history, and audit events commit together. Submission receipts prevent duplicate sends. Legacy routing identifiers remain unchanged; new numbers use the existing office/type prefixes and six digits.

## Authorization

Superadmins and document controllers retain global document visibility. Administration, reports, metrics, and the API contract are superadmin-only. Regular access uses exact office membership, assigned extra offices/types, CC, ATTN, sender identity, and historical forwarding. Private restrictions take precedence over regular grants. Private person routing permits the sender and named recipient; private office routing permits the sender and receiving office. Historical substring matches never grant access to unrelated office tokens.

Existing records identify people by full name. New user creation prevents duplicate names, and renaming a user referenced by a document is rejected to avoid transferring access or orphaning a recipient. A future identifier-based identity migration must preserve the recorded names.

Sessions use random opaque tokens; only their SHA-256 values are stored. The API reloads account permissions and active status for each request. Sessions expire after eight hours and after thirty minutes of inactivity. Writes require the session's CSRF token and expected Origin. Login attempts are throttled by account and account/IP. No public signup or password reset endpoint is exposed.

## Compatibility and files

PHP `$2y$` hashes are verified through a runtime prefix adapter, with real PHP/Unicode fixtures. Imported hashes are not rewritten on login. Status parsing projects compact, historical, and truncated office formats without updating stored strings. New status writes use office codes to fit the existing 50-character limit. Times are transferred and queried in UTC; presentation and calendar-day durations use Asia/Manila.

Private PDF bytes are stored under opaque keys, outside Node's static assets. XAMPP is denied access to the entire rebuild directory. Source bytes are immutable; each upload creates a new version. PDF parsing rejects invalid, encrypted, or active-content PDFs. Download and freeze operations recheck SHA-256. Local approvals reference a frozen version. An uploaded replacement supersedes old approvals; signed artifacts retain their source version/hash.

External links are displayed only for HTTP(S) URLs, without fetching their content. Public verification returns only validity, routing number, and general status; private details require authorization. QR images are generated locally. Compatibility PHP-style URLs redirect on the new host; existing links on the original host continue to use the original application.

## Deployment boundary

The AWS test environment is a copy, not a cutover or a live synchronization. It uses one Fargate task, Single-AZ RDS, encrypted/private S3, and retained backups. Database connections verify TLS using Amazon's RDS CA bundle. Credentials are injected from Secrets Manager. Single-AZ interruptions are accepted for this testing environment. Production certification, identity federation, retention schedules, and high availability require separate agency decisions.
