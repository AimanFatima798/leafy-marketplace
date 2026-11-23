ALTER TABLE orders
  MODIFY user_id BIGINT UNSIGNED NULL;

ALTER TABLE order_item_status_history
  MODIFY changed_by BIGINT UNSIGNED NULL;

ALTER TABLE payment_transactions
  MODIFY provider ENUM('payfast', 'simulation') NOT NULL;

CREATE TABLE guest_order_contacts (
  order_id BIGINT UNSIGNED NOT NULL,
  full_name VARCHAR(120) NOT NULL,
  phone VARCHAR(32) NOT NULL,
  email VARCHAR(254) NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (order_id),
  KEY idx_guest_order_contacts_email (email),
  CONSTRAINT fk_guest_order_contacts_order FOREIGN KEY (order_id) REFERENCES orders (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE guest_order_access (
  order_id BIGINT UNSIGNED NOT NULL,
  tracking_token_hash BINARY(32) NOT NULL,
  idempotency_key CHAR(36) NOT NULL,
  claimed_by BIGINT UNSIGNED NULL,
  claimed_at TIMESTAMP(3) NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (order_id),
  UNIQUE KEY uq_guest_order_access_token (tracking_token_hash),
  UNIQUE KEY uq_guest_order_access_idempotency (idempotency_key),
  KEY idx_guest_order_access_claimed (claimed_by, claimed_at),
  CONSTRAINT fk_guest_order_access_order FOREIGN KEY (order_id) REFERENCES orders (id) ON DELETE CASCADE,
  CONSTRAINT fk_guest_order_access_claimed_by FOREIGN KEY (claimed_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
