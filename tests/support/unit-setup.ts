// Unit tests never touch external services: no database, no Telegram, no Blob.
delete process.env.DATABASE_URL;
delete process.env.TG_KEY;
delete process.env.OWNER_ID;
delete process.env.BLOB_READ_WRITE_TOKEN;
