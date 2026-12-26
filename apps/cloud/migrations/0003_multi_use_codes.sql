-- 支持多次复用 / 永久有效的亲友激活码，以及管理员停用控制
ALTER TABLE redeem_codes ADD COLUMN max_uses INTEGER NOT NULL DEFAULT 1;
ALTER TABLE redeem_codes ADD COLUMN used_count INTEGER NOT NULL DEFAULT 0;

UPDATE redeem_codes
SET used_count = 1
WHERE redeemed_by_user_id IS NOT NULL AND used_count = 0;

CREATE TABLE IF NOT EXISTS redeem_code_redemptions (
  code TEXT NOT NULL,
  user_id TEXT NOT NULL,
  redeemed_at INTEGER NOT NULL,
  PRIMARY KEY (code, user_id)
);

CREATE INDEX IF NOT EXISTS idx_redeem_code_redemptions_user
  ON redeem_code_redemptions (user_id, redeemed_at DESC);
