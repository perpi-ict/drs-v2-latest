# Controls and verification

This implementation is standards-aligned engineering for a test environment. It is not an ISO certification or a legal compliance determination. Organizational controls require PERPI ownership and evidence beyond software.

| Reference / objective | Implemented control | Verification | Agency owner |
| --- | --- | --- | --- |
| ISO/IEC 27001 and 27002: access control | Central guards; role/office/private policies; restricted runtime grants; disabled-account checks | Domain, API, and browser tests; audit privilege rejection | ICT administrator |
| ISO/IEC 27001: authentication | Existing bcrypt verification, random sessions, CSRF/Origin checks, throttling, idle/absolute expiry | PHP hash fixtures; negative API checks | ICT administrator |
| ISO/IEC 27001: cryptography | HTTPS, verified RDS TLS, private encrypted S3, encrypted authenticated local backups | CDK template; recovery rehearsal; deployment checks | AWS account administrator |
| ISO/IEC 27001: event evidence | Actor/action/time and before/after events; runtime cannot update/delete audit events | Transaction tests and grant rejection | ICT / records officer |
| ISO/IEC 27001: continuity and change control | Versioned infrastructure, retained database/storage, seven-day RDS recovery retention, rollback and restore procedures | Build, synthesized template, recovery reports | ICT administrator |
| ISO 15489-1: authenticity and integrity | Preserved IDs/history, immutable file versions, checksums, no physical deletion of legacy rows | Baseline reconciliation and preservation report | Records officer |
| ISO/IEC 25010: product quality | Strict TypeScript, shared contracts, functional and concurrency tests, dependency audit | `npm run check`, API/browser suites | Development maintainer |
| WCAG 2.2 AA target | Keyboard controls, visible labels/focus, native modal focus, responsive layout, contrast | Axe and browser checks; human staff trials still required | Product owner |
| NPC Circular 2023-06: privacy/security | Private access precedence, minimal public verification, no third-party QR service, restricted logs | Unauthorized details/list/report tests | Data protection officer |

## Operating responsibilities

- Records remain retained. Do not add automated disposal. The records officer must define any retention/disposition policy and required National Archives authority before destruction is implemented.
- Keep the backup key separate from encrypted backups in an agency-controlled secret store. Test restoration after significant storage/schema changes.
- Review audit events and CloudWatch alarms. Limit AWS and database maintenance access. Remove access when personnel leave.
- Apply dependency/security patches through the recorded checks, and retain release evidence. A copied production credential remains sensitive even in a showcase database.
- Complete a staff usability trial before agency-wide use. Automated accessibility checks cover only tested pages and do not establish full WCAG conformance.
- Before production adoption, complete the agency risk assessment, privacy impact assessment, incident response ownership, multifactor/SSO decision, recovery objectives, and approval of the hosting region.

## Threat model

Untrusted inputs include browser requests, document links, PDFs, and signing callbacks. Main threats are unauthorized document disclosure, forged status changes, stale writes, duplicate submissions, malicious file delivery, lost records, and provider replay/substitution. Server authorization, strict inputs, CSRF/Origin verification, revisions, idempotency receipts, PDF checks, authenticated backups, and pinned signing hashes address these threats.

Database/AWS administrators and the workstation operator remain trusted actors. Append-only application privileges do not prevent a database administrator from changing records. Restricted administrative access, retained backup evidence, and organizational review are required. External document-provider availability remains outside this application's control.
