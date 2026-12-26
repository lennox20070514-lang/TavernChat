-- 为已存在的 users 表增加自定义头像字段（存储压缩后的轻量 DataURL）
ALTER TABLE users ADD COLUMN avatar TEXT NOT NULL DEFAULT '';
