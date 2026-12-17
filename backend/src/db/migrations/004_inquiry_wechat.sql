-- 004: Chinese guests often have only WeChat. An inquiry needs a phone or a WeChat ID (or both),
-- and records which language the guest used, so staff can answer in it.
ALTER TABLE inquiries ADD COLUMN wechat VARCHAR(64);
ALTER TABLE inquiries ADD COLUMN language VARCHAR(8)
  CONSTRAINT ck_inquiries_language CHECK (language IN ('vi','en','cn','tw'));
ALTER TABLE inquiries ALTER COLUMN phone DROP NOT NULL;
ALTER TABLE inquiries ADD CONSTRAINT ck_inquiries_contact CHECK (phone IS NOT NULL OR wechat IS NOT NULL);
