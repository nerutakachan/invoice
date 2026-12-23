-- Select the existing QA database and back it up before execution.
-- Legacy updated_at remains NULL. No invoice or master data is rewritten.
SET @qa_invoice_ddl = IF(EXISTS (
    SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'invoice_qa_invoices' AND COLUMN_NAME = 'updated_at'
), 'SELECT 1', 'ALTER TABLE invoice_qa_invoices ADD COLUMN updated_at TIMESTAMP(6) NULL DEFAULT NULL');
PREPARE qa_invoice_stmt FROM @qa_invoice_ddl;
EXECUTE qa_invoice_stmt;
DEALLOCATE PREPARE qa_invoice_stmt;

SET @qa_invoice_ddl = IF(EXISTS (
    SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'invoice_qa_invoices' AND COLUMN_NAME = 'sort_at'
), 'SELECT 1', 'ALTER TABLE invoice_qa_invoices ADD COLUMN sort_at TIMESTAMP(6) GENERATED ALWAYS AS (COALESCE(updated_at, created_at)) STORED');
PREPARE qa_invoice_stmt FROM @qa_invoice_ddl;
EXECUTE qa_invoice_stmt;
DEALLOCATE PREPARE qa_invoice_stmt;

SET @qa_invoice_ddl = IF(EXISTS (
    SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'invoice_qa_invoices' AND INDEX_NAME = 'invoice_qa_invoices_by_updated'
), 'SELECT 1', 'ALTER TABLE invoice_qa_invoices ADD INDEX invoice_qa_invoices_by_updated (account_id, sort_at, id)');
PREPARE qa_invoice_stmt FROM @qa_invoice_ddl;
EXECUTE qa_invoice_stmt;
DEALLOCATE PREPARE qa_invoice_stmt;
SET @qa_invoice_ddl = NULL;
