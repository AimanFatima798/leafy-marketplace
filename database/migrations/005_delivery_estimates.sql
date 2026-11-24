ALTER TABLE plants
  ADD COLUMN delivery_min_days TINYINT UNSIGNED NOT NULL DEFAULT 3 AFTER low_stock_threshold,
  ADD COLUMN delivery_max_days TINYINT UNSIGNED NOT NULL DEFAULT 5 AFTER delivery_min_days,
  ADD CONSTRAINT chk_plants_delivery_days
    CHECK (
      delivery_min_days BETWEEN 1 AND 60
      AND delivery_max_days BETWEEN delivery_min_days AND 60
    );

ALTER TABLE orders
  ADD COLUMN delivery_min_days_snapshot TINYINT UNSIGNED NULL AFTER address_snapshot,
  ADD COLUMN delivery_max_days_snapshot TINYINT UNSIGNED NULL AFTER delivery_min_days_snapshot,
  ADD COLUMN estimated_delivery_start_date DATE NULL AFTER delivery_max_days_snapshot,
  ADD COLUMN estimated_delivery_end_date DATE NULL AFTER estimated_delivery_start_date,
  ADD CONSTRAINT chk_orders_delivery_estimate
    CHECK (
      (
        delivery_min_days_snapshot IS NULL
        AND delivery_max_days_snapshot IS NULL
        AND estimated_delivery_start_date IS NULL
        AND estimated_delivery_end_date IS NULL
      )
      OR (
        delivery_min_days_snapshot BETWEEN 1 AND 60
        AND delivery_max_days_snapshot BETWEEN delivery_min_days_snapshot AND 60
        AND estimated_delivery_start_date IS NOT NULL
        AND estimated_delivery_end_date >= estimated_delivery_start_date
      )
    );
