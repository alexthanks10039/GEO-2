-- Editor-controlled order of catalog records on the site (services, cases, knowledge, partners).
-- Before: the site listed records by updated_at DESC, so every save moved a record to the top.
-- Additive: a nullable column; NULL (a new record) sorts first, as before. Order changes are not versioned
-- (they do not touch draft/published data) but are written to cms_audit_log.
ALTER TABLE cms_content ADD COLUMN IF NOT EXISTS sort_order integer;
-- Start from the order visitors see today.
UPDATE cms_content AS c SET sort_order = r.n
FROM (SELECT id, row_number() OVER (PARTITION BY content_type ORDER BY updated_at DESC) AS n FROM cms_content) AS r
WHERE c.id = r.id AND c.sort_order IS NULL;
CREATE INDEX IF NOT EXISTS cms_content_order_idx ON cms_content (content_type, sort_order);
-- Rollback (manual, owner-approved only): DROP INDEX cms_content_order_idx; ALTER TABLE cms_content DROP COLUMN sort_order;
