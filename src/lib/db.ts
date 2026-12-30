import "server-only";
import postgres from "postgres";

declare global {
  // eslint-disable-next-line no-var
  var __sql: ReturnType<typeof postgres> | undefined;
}

export const sql = globalThis.__sql ?? postgres(process.env.DATABASE_URL!, {
  max: 3,
  idle_timeout: 20,
  connect_timeout: 10,
  // Required for Neon pooler; harmless for local Postgres.app.
  prepare: false,
});

if (process.env.NODE_ENV !== "production") globalThis.__sql = sql;
