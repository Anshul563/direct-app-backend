// drizzle.config.ts
import { defineConfig } from "drizzle-kit";
import dotenv from "dotenv";
dotenv.config();
export default defineConfig({
    schema: "./src/db/schema.ts", // Where your tables are defined
    out: "./drizzle", // Where migration files will be saved
    dialect: "postgresql",
    dbCredentials: {
        url: process.env.DATABASE_URL,
    },
    verbose: true,
    strict: false,
});
//# sourceMappingURL=drizzle.config.js.map