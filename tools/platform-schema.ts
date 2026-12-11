export const platformStatements = [
  `CREATE TABLE IF NOT EXISTS schema_version (revision INT PRIMARY KEY, applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP) ENGINE=InnoDB`,
  `CREATE TABLE IF NOT EXISTS sessions (token_hash CHAR(64) PRIMARY KEY, user_id INT NOT NULL, csrf_token CHAR(64) NOT NULL, expires_at DATETIME NOT NULL, last_seen DATETIME NOT NULL, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, KEY idx_sessions_user (user_id)) ENGINE=InnoDB`,
  `CREATE TABLE IF NOT EXISTS login_attempts (attempt_key CHAR(64) PRIMARY KEY, attempts INT NOT NULL DEFAULT 0, last_attempt DATETIME NOT NULL) ENGINE=InnoDB`,
  `CREATE TABLE IF NOT EXISTS document_metadata (routing_number VARCHAR(50) PRIMARY KEY, revision INT NOT NULL DEFAULT 0, deleted_at DATETIME NULL, completion_at DATETIME NULL) ENGINE=InnoDB`,
  `CREATE TABLE IF NOT EXISTS audit_events (id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY, actor_id INT NULL, action VARCHAR(80) NOT NULL, resource VARCHAR(128) NOT NULL, before_value LONGTEXT NULL, after_value LONGTEXT NULL, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, KEY idx_audit_resource (resource)) ENGINE=InnoDB`,
  `CREATE TABLE IF NOT EXISTS request_receipts (user_id INT NOT NULL, request_key VARCHAR(64) NOT NULL, body_hash CHAR(64) NOT NULL, routing_number VARCHAR(50) NOT NULL, PRIMARY KEY(user_id,request_key)) ENGINE=InnoDB`,
  `CREATE TABLE IF NOT EXISTS document_deliveries (routing_number VARCHAR(50) PRIMARY KEY, delivery_no INT UNSIGNED NOT NULL DEFAULT 1, to_office VARCHAR(100) NOT NULL, sent_by INT NOT NULL, include_attention BOOLEAN NOT NULL) ENGINE=InnoDB`,
  `CREATE TABLE IF NOT EXISTS document_reads (user_id INT NOT NULL, routing_number VARCHAR(50) NOT NULL, delivery_no INT UNSIGNED NOT NULL, PRIMARY KEY (user_id, routing_number)) ENGINE=InnoDB`,
  `CREATE TABLE IF NOT EXISTS document_attachments (id CHAR(36) PRIMARY KEY, routing_number VARCHAR(50) NOT NULL, storage_key VARCHAR(200) NOT NULL, filename VARCHAR(180) NOT NULL, mime VARCHAR(100) NOT NULL, byte_size INT UNSIGNED NOT NULL, sha256 CHAR(64) NOT NULL, uploaded_by INT NOT NULL, created_at DATETIME NOT NULL, UNIQUE KEY attachment_identity (routing_number,sha256,filename), KEY attachment_listing (routing_number,created_at,id)) ENGINE=InnoDB`,
  `CREATE TABLE IF NOT EXISTS document_completion_handling (history_id BIGINT UNSIGNED PRIMARY KEY, handling ENUM('paperless','paper_used','unknown') NOT NULL) ENGINE=InnoDB`,
  `INSERT IGNORE INTO schema_version (revision) VALUES (1), (2), (3), (4)`,
];
