// src/db/index.ts
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.js';
import dotenv from 'dotenv';
dotenv.config();
// Create a connection pool (better for performance than a single client)
const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
});
// Initialize Drizzle with the pool and your schema
export const db = drizzle(pool, { schema });
//# sourceMappingURL=index.js.map