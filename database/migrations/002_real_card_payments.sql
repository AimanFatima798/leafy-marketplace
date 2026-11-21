UPDATE orders
SET payment_status = 'pending'
WHERE payment_status = 'demo_paid';

UPDATE orders
SET payment_method = 'cod'
WHERE payment_method = 'demo';

ALTER TABLE orders
  MODIFY payment_method ENUM('cod', 'card') NOT NULL,
  MODIFY payment_status ENUM('pending', 'paid', 'failed', 'cancelled') NOT NULL DEFAULT 'pending',
  ADD KEY idx_orders_payment_status_created (payment_status, created_at DESC);

CREATE TABLE payment_transactions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  order_id BIGINT UNSIGNED NOT NULL,
  provider ENUM('payfast') NOT NULL,
  basket_id VARCHAR(64) NOT NULL,
  amount DECIMAL(12,2) NOT NULL,
  currency CHAR(3) NOT NULL,
  status ENUM('initiated', 'pending', 'paid', 'failed', 'cancelled') NOT NULL DEFAULT 'initiated',
  gateway_transaction_reference VARCHAR(128) NULL,
  gateway_response_code VARCHAR(32) NULL,
  failure_reason VARCHAR(255) NULL,
  verified_at TIMESTAMP(3) NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_payment_transactions_basket (basket_id),
  UNIQUE KEY uq_payment_transactions_provider_reference (provider, gateway_transaction_reference),
  KEY idx_payment_transactions_order_status (order_id, status, created_at DESC),
  KEY idx_payment_transactions_status_updated (status, updated_at),
  CONSTRAINT chk_payment_transactions_amount CHECK (amount >= 0),
  CONSTRAINT fk_payment_transactions_order FOREIGN KEY (order_id) REFERENCES orders (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
