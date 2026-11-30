-- Browse category for antique pieces (filtered by age metadata, not product.categoryId).

INSERT INTO "Category" ("id", "name", "slug", "description", "isActive", "sortOrder", "createdAt", "updatedAt")
SELECT
  'categ_antique_origin_carpets',
  'Antique',
  'antique',
  'Antique handmade carpets and textiles — filtered by age, not weave type.',
  true,
  5,
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
WHERE NOT EXISTS (
  SELECT 1 FROM "Category" WHERE "slug" = 'antique'
);

UPDATE "Category"
SET "name" = 'Antique', "sortOrder" = 5, "isActive" = true, "updatedAt" = CURRENT_TIMESTAMP
WHERE "slug" = 'antique';
