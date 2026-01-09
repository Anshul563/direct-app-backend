import pg from "pg";
import dotenv from "dotenv";
dotenv.config();

const { Pool } = pg;
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
});

const migration = `
-- Drop existing constraints if they conflict (optional/risky, but useful for dev)
-- ALTER TABLE messages DROP CONSTRAINT IF EXISTS messages_receiver_id_users_id_fk;

-- 1. Create Groups Table
CREATE TABLE IF NOT EXISTS groups (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT,
  avatar_url TEXT,
  only_admins_can_post BOOLEAN DEFAULT false,
  hide_member_list BOOLEAN DEFAULT false,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- 2. Create Group Members Table
CREATE TABLE IF NOT EXISTS group_members (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  group_id INTEGER NOT NULL REFERENCES groups(id),
  role TEXT DEFAULT 'member', -- 'admin', 'member'
  joined_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- 3. Modify Messages Table
-- Add group_id column
ALTER TABLE messages ADD COLUMN IF NOT EXISTS group_id INTEGER REFERENCES groups(id);

-- Alter receiver_id to be nullable
ALTER TABLE messages ALTER COLUMN receiver_id DROP NOT NULL;
`;

async function run() {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(migration);
    await client.query("COMMIT");
    console.log("Migration successful");
  } catch (e) {
    await client.query("ROLLBACK");
    console.error("Migration failed", e);
  } finally {
    client.release();
    pool.end();
  }
}

run();
