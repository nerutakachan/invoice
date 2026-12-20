-- Apply to the selected QA database after schema.sql, qa-invoices.sql and qa-images.sql.
-- The existing account, invoice and image records are preserved.
SET @qa_master_image_index_sql = IF(EXISTS (
    SELECT 1 FROM information_schema.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'invoice_qa_image_versions' AND NON_UNIQUE = 0
    GROUP BY INDEX_NAME
    HAVING GROUP_CONCAT(COLUMN_NAME ORDER BY SEQ_IN_INDEX SEPARATOR ',') = 'account_id,id'
), 'SELECT 1', 'ALTER TABLE invoice_qa_image_versions ADD UNIQUE KEY qa_image_version_owner_id (account_id, id)');
PREPARE qa_master_image_index FROM @qa_master_image_index_sql;
EXECUTE qa_master_image_index;
DEALLOCATE PREPARE qa_master_image_index;
SET @qa_master_image_index_sql = NULL;

CREATE TABLE IF NOT EXISTS invoice_qa_issuers (
    account_id BIGINT UNSIGNED NOT NULL,
    id VARCHAR(41) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    position INT UNSIGNED NOT NULL,
    profile_json JSON NOT NULL,
    logo_version_id CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NULL,
    seal_version_id CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NULL,
    seal_width_px TINYINT UNSIGNED NOT NULL DEFAULT 32,
    seal_width_mm TINYINT UNSIGNED NULL,
    revision BIGINT UNSIGNED NOT NULL DEFAULT 1,
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    PRIMARY KEY (account_id, id),
    UNIQUE KEY qa_issuer_id (id),
    INDEX qa_issuer_position (account_id, position, id),
    CONSTRAINT qa_issuer_account_fk FOREIGN KEY (account_id) REFERENCES invoice_qa_registered_accounts (id),
    CONSTRAINT qa_issuer_logo_fk FOREIGN KEY (account_id, logo_version_id) REFERENCES invoice_qa_image_versions (account_id, id),
    CONSTRAINT qa_issuer_seal_fk FOREIGN KEY (account_id, seal_version_id) REFERENCES invoice_qa_image_versions (account_id, id),
    CHECK (JSON_TYPE(profile_json) = 'OBJECT'),
    CHECK (seal_width_px BETWEEN 16 AND 96),
    CHECK (seal_width_mm IS NULL OR seal_width_mm BETWEEN 5 AND 30),
    CHECK (revision > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS invoice_qa_issuer_bank_accounts (
    account_id BIGINT UNSIGNED NOT NULL,
    id VARCHAR(41) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    issuer_id VARCHAR(41) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    position INT UNSIGNED NOT NULL,
    details_json JSON NOT NULL,
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    PRIMARY KEY (account_id, id),
    UNIQUE KEY qa_bank_id (id),
    INDEX qa_bank_issuer_position (account_id, issuer_id, position, id),
    CONSTRAINT qa_bank_issuer_fk FOREIGN KEY (account_id, issuer_id) REFERENCES invoice_qa_issuers (account_id, id),
    CHECK (JSON_TYPE(details_json) = 'OBJECT')
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS invoice_qa_customers (
    account_id BIGINT UNSIGNED NOT NULL,
    id VARCHAR(41) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    profile_json JSON NOT NULL,
    revision BIGINT UNSIGNED NOT NULL DEFAULT 1,
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    PRIMARY KEY (account_id, id),
    UNIQUE KEY qa_customer_id (id),
    CONSTRAINT qa_customer_account_fk FOREIGN KEY (account_id) REFERENCES invoice_qa_registered_accounts (id),
    CHECK (JSON_TYPE(profile_json) = 'OBJECT'),
    CHECK (revision > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS invoice_qa_business_settings (
    account_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
    settings_json JSON NOT NULL,
    revision BIGINT UNSIGNED NOT NULL DEFAULT 1,
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    CONSTRAINT qa_settings_account_fk FOREIGN KEY (account_id) REFERENCES invoice_qa_registered_accounts (id),
    CHECK (JSON_TYPE(settings_json) = 'OBJECT'),
    CHECK (revision > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
