-- CAL-1: calculator prices and formulas live in the CMS as a single record of type 'calculator'
-- (draft/publish, versions, audit and optimistic locking come from the CMS lifecycle).
-- Additive and backward compatible: only the allowed content types grow.
ALTER TABLE cms_content DROP CONSTRAINT IF EXISTS cms_content_content_type_check;
ALTER TABLE cms_content ADD CONSTRAINT cms_content_content_type_check
  CHECK (content_type IN ('case', 'service', 'knowledge', 'partner', 'page', 'calculator'));
