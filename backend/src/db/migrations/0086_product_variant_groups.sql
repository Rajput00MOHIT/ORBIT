-- Migration 0086: Product variant grouping (e.g. 500ml / 1L / 2kg) for Buyer PDP (T-10)
ALTER TABLE products
  ADD COLUMN IF NOT EXISTS product_group_key VARCHAR(80);

CREATE INDEX IF NOT EXISTS idx_products_group_key
  ON products (product_group_key)
  WHERE product_group_key IS NOT NULL;

-- Auto-populate variant groups from SKU family prefix (e.g. WK-MLK-500 & WK-MLK-1000 -> WK-MLK)
UPDATE products
SET product_group_key = regexp_replace(sku_code, '-[0-9]+[A-Za-z]*$', '')
WHERE product_group_key IS NULL
  AND sku_code ~ '^[A-Za-z]+-[A-Za-z]+-[0-9]+[A-Za-z]*$';
