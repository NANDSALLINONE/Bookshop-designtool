-- Protect the internal 14-digit barcode format within each shop, including inactive items.
-- Other barcode formats and blank barcodes keep their existing behavior.
create unique index if not exists pos_items_generated_barcode_unique
    on public.pos_items (owner, barcode)
    where barcode ~ '^2999[0-9]{10}$';
