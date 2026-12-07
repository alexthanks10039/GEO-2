// Integration tests run against a real, disposable PostgreSQL database.
// CI provides one via a service container; locally see docs/QA_CHECKLIST.md.
const url = process.env.TEST_DATABASE_URL;
if (!url) {
  throw new Error(
    "TEST_DATABASE_URL is not set. Integration tests need a disposable PostgreSQL database " +
      "(never point this at production). See docs/QA_CHECKLIST.md → Integration tests.",
  );
}
process.env.DATABASE_URL = url;
process.env.DATABASE_SSL = process.env.DATABASE_SSL ?? "false";
process.env.CMS_FALLBACK_TO_SEED = "false";
delete process.env.TG_KEY;
delete process.env.OWNER_ID;
