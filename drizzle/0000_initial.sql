CREATE TABLE users (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE,
  salt TEXT NOT NULL, password_hash TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE groups (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, owner_id TEXT NOT NULL REFERENCES users(id),
  invite_token TEXT NOT NULL UNIQUE
);
--> statement-breakpoint
CREATE TABLE members (
  group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id),
  joined_at INTEGER NOT NULL,
  PRIMARY KEY(group_id,user_id)
);
--> statement-breakpoint
CREATE TRIGGER member_limit BEFORE INSERT ON members
WHEN NOT EXISTS (SELECT 1 FROM members WHERE group_id=NEW.group_id AND user_id=NEW.user_id)
AND (SELECT COUNT(*) FROM members WHERE group_id=NEW.group_id)>=12
BEGIN SELECT RAISE(ABORT,'Group member limit reached'); END;
--> statement-breakpoint
CREATE TABLE expenses (
  id TEXT PRIMARY KEY, group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  payer_id TEXT NOT NULL, creator_id TEXT NOT NULL, amount INTEGER NOT NULL CHECK(amount>0),
  description TEXT NOT NULL, date TEXT NOT NULL, category TEXT NOT NULL,
  split_mode TEXT NOT NULL CHECK(split_mode IN ('equal','custom')),
  FOREIGN KEY(group_id,payer_id) REFERENCES members(group_id,user_id),
  FOREIGN KEY(group_id,creator_id) REFERENCES members(group_id,user_id)
);
--> statement-breakpoint
CREATE TABLE splits (
  expense_id TEXT NOT NULL REFERENCES expenses(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id), amount INTEGER NOT NULL CHECK(amount>=0),
  PRIMARY KEY(expense_id,user_id)
);
--> statement-breakpoint
CREATE TABLE settlements (
  id TEXT PRIMARY KEY, group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  from_id TEXT NOT NULL, to_id TEXT NOT NULL, creator_id TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK(amount>0), date TEXT NOT NULL,
  CHECK(from_id<>to_id),
  FOREIGN KEY(group_id,from_id) REFERENCES members(group_id,user_id),
  FOREIGN KEY(group_id,to_id) REFERENCES members(group_id,user_id),
  FOREIGN KEY(group_id,creator_id) REFERENCES members(group_id,user_id)
);
--> statement-breakpoint
CREATE INDEX idx_expenses_group ON expenses(group_id,date);
--> statement-breakpoint
CREATE INDEX idx_settlements_group ON settlements(group_id,date);
--> statement-breakpoint
CREATE INDEX idx_members_user ON members(user_id);
