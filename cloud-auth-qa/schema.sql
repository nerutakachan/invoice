CREATE DATABASE IF NOT EXISTS invoice_cloud_auth_qa CHARACTER SET utf8mb4;
USE invoice_cloud_auth_qa;

CREATE TABLE IF NOT EXISTS invoice_qa_registered_accounts (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    display_name VARCHAR(80) NOT NULL,
    email VARCHAR(254) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
