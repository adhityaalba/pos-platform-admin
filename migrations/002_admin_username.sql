ALTER TABLE admin_users ADD COLUMN username text UNIQUE
  CHECK (username ~ '^[a-z0-9][a-z0-9_.-]{0,63}$');
