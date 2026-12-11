# Local and AWS operations

## Current local environment

Open `http://localhost:5173`. Keep the isolated database (`npm run local:database`) and the app (`npm run dev`) running. Database records and files persist across process restarts. Showcase credentials live in `.data/demo-accounts.json`. The original database is on port 3306; the isolated copy is on 33307.

Before upgrading an existing instance, apply `npm run platform:migrate` against the isolated target with the maintenance account. This upgrade adds attachment metadata to the platform schema. Back up the platform schema and the private storage volume together. The app accepts up to 15 MB per file and handles three uploads at a time per instance. The browser sends attachment batches one file at a time. Keep the upstream request body limit above 15 MB to allow multipart headers.

## Digital adoption tracker

Superadmins open **Reports → Digital adoption** and select a Manila calendar month. Department counts attribute sends to the sending office and actions and completions to the acting office. Staff participation counts currently enabled accounts who sent a document or recorded a status, edit, or feedback in the selected month. Staff see their own current-month figures in **My Activity**.

Digital coverage counts documents sent in the selected month with a PDF, attachment, or HTTP/HTTPS link currently on the record. At completion, the acting employee records whether paper was used during the routing. The tracker uses the latest completion per document within the selected month. Paperless share divides fully digital completions by completions with known paper use. A separate coverage count shows how many completions have a known outcome. Historic completions without a declaration are unknown. The platform migration adds the new declaration table and leaves original routing data intact.

The installed XAMPP engine is MariaDB 10.4. The AWS target is supported MariaDB 10.11. A cloud restoration must pass reconciliation before enabling the service. The Docker Compose configuration provides 10.11 for local compatibility testing when Docker is available; its data volume is separate from the Windows fallback instance.

## AWS rollout

Use an approved locally authenticated AWS profile. Never put access keys in this repository or send them through chat. Set `AWS_PROFILE` and `AWS_REGION=ap-southeast-1` in the shell. Run `aws sts get-caller-identity` and confirm the intended account.

1. Run the local acceptance checks and `data:preservation`. Preserve the resulting evidence. The initial encrypted source backup contains the original 45 accounts; local showcase/test additions are not uploaded.
2. Build the runtime image: `docker build --target runtime -t perpi-drs:showcase .`. Build the separate maintenance image: `docker build --target maintenance -t perpi-drs:showcase-maintenance .`. Validate the stack with `npm run synth -w @perpi/infrastructure -- --no-lookups -c enableApp=true`.
3. Deploy the data/infrastructure stage: `npm run deploy -w @perpi/infrastructure -- --outputs-file ../.data/aws-outputs.json`. The application is intentionally disabled until the copy is restored.
4. Authenticate Docker with ECR using AWS CLI, tag both images using the `RepositoryUri` output, and push `:showcase` and `:showcase-maintenance`. No source data or `.env` enters either image. The runtime image excludes development and infrastructure dependencies.
5. Upload the encrypted baseline and its key: `npm run cloud:upload -- <FilesBucket> <BackupKeySecret>`. The key is stored in Secrets Manager; the encrypted snapshot is in private S3.
6. Run the `MaintenanceTask` in the `Cluster` using the `PublicSubnets` and `ApplicationSecurityGroup` outputs, with public IP assignment enabled for access to ECR/S3. Its default command restores `migration/source.aes`, verifies the copy, then applies the separate platform schema/grants. Check task exit code zero and the reconciliation report in `LogGroup`. Existing targets are never replaced automatically.
7. To add dedicated showcase accounts, run the maintenance task again with its command overridden to `node --import tsx tools/cloud-accounts.ts`. Download `s3://<FilesBucket>/migration/demo-accounts.aes` to `.data/`, then run `npx tsx tools/cloud-read-accounts.ts .data/demo-accounts.aes`. The decrypted file stays local and ignored.
8. Enable the service: `npm run deploy -w @perpi/infrastructure -- -c enableApp=true --outputs-file ../.data/aws-outputs.json`. Read `ShowcaseUrl`.
9. Set its HTTPS origin using a second deployment with both `-c enableApp=true` and `-c appOrigin=https://<ShowcaseUrl-host>`. The initial placeholder origin deliberately prevents login until the actual service address is configured. Do not include a trailing slash.
10. Sign in, complete a routing transaction, test private visibility, printing/QR, and file persistence across an app deployment. The showcase is ready only after these AWS checks pass.

The architecture has one app task and one Single-AZ database. It remains available after IT Day, but failures can cause interruption. Retained RDS/S3 resources continue incurring charges. Application health checks, database CPU/storage alarms, CloudWatch logs, and image scanning are configured. Account operators must review those signals and AWS billing.

## Backup and recovery

`npm run data:backup` saves encrypted records/platform snapshots taken within one database snapshot, plus an authenticated encrypted bundle of local document files. Keep the complete group and `BACKUP_KEY` together in the recovery inventory, with the key stored separately.

`npm run data:recovery-check` creates backups, restores them to new databases, checks schema/row hashes, and restores local files with SHA-256 verification. It saves `.data/recovery-report.json`. It never replaces running data.

Manual restoration uses `npm run data:restore -- <backup.aes> <new-database-name> [files.aes]`. Restore the platform backup to a separate new platform name. Point a stopped app at the recovered pair, provision restricted grants, verify access and file paths, then restart. Recovery refuses an existing destination. Confirm the selected host and new names before invocation.

On AWS, use RDS point-in-time restoration to a new instance and S3 object versions. Preserve both database schemas. Change the app endpoint only after integrity checks, secrets/grants, and a routing/file test pass. Never restore over the source application database.

## Rollback

An application rollback redeploys the previous immutable image tag/digest against the same retained database. The runtime performs no schema migration. Keep the platform schema compatible with the deployed release. If database recovery is required, stop writes and restore to a new instance first. No original-site DNS or production cutover is part of this showcase.
