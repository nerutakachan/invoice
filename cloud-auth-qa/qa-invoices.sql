CREATE TABLE IF NOT EXISTS invoice_qa_invoices (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    account_id BIGINT UNSIGNED NOT NULL,
    app_state JSON NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX invoice_qa_invoices_by_account (account_id, id),
    CONSTRAINT invoice_qa_invoices_account_fk FOREIGN KEY (account_id)
        REFERENCES invoice_qa_registered_accounts (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
