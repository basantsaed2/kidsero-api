-- Paymob configuration moves fully to the payment method (extension fields):
-- the inquiry API key (AES-256-GCM, write-only) and the redirection URL.
-- Additive and nullable: existing rows are kept unchanged.

-- AlterTable
ALTER TABLE `payment_methods` ADD COLUMN `api_key_encrypted` TEXT NULL,
    ADD COLUMN `redirection_url` VARCHAR(500) NULL;
