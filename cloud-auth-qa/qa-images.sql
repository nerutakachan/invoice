CREATE TABLE IF NOT EXISTS invoice_qa_image_assets (
    id CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
    account_id BIGINT UNSIGNED NOT NULL,
    sha256 CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    mime VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    byte_length INT UNSIGNED NOT NULL,
    width INT UNSIGNED NOT NULL,
    height INT UNSIGNED NOT NULL,
    is_original TINYINT UNSIGNED NOT NULL DEFAULT 0,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY qa_image_owner_hash (account_id, sha256),
    UNIQUE KEY qa_image_owner_id (account_id, id),
    CONSTRAINT qa_image_account_fk FOREIGN KEY (account_id) REFERENCES invoice_qa_registered_accounts (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS invoice_qa_image_versions (
    id CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
    account_id BIGINT UNSIGNED NOT NULL,
    original_id CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    processed_id CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    kind ENUM('logo', 'seal') NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY qa_image_version_pair (account_id, original_id, processed_id, kind),
    CONSTRAINT qa_image_version_original_fk FOREIGN KEY (account_id, original_id)
        REFERENCES invoice_qa_image_assets (account_id, id),
    CONSTRAINT qa_image_version_processed_fk FOREIGN KEY (account_id, processed_id)
        REFERENCES invoice_qa_image_assets (account_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
