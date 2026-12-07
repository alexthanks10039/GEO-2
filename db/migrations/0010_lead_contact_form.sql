-- Contact form on the homepage (name, phone, task, consent) shares geo_leads with calculator leads.
-- Additive and backward compatible: existing rows become kind='calculator' with no name/message/consent.
ALTER TABLE geo_leads ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'calculator';
ALTER TABLE geo_leads ADD COLUMN IF NOT EXISTS name text;
ALTER TABLE geo_leads ADD COLUMN IF NOT EXISTS message text;
-- When the visitor ticked the personal-data consent box (proof of consent).
ALTER TABLE geo_leads ADD COLUMN IF NOT EXISTS consent_at timestamptz;

ALTER TABLE geo_leads DROP CONSTRAINT IF EXISTS geo_leads_kind_check;
ALTER TABLE geo_leads ADD CONSTRAINT geo_leads_kind_check CHECK (kind IN ('calculator', 'contact'));
