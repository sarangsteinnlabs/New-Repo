import "dotenv/config";
import { randomUUID, timingSafeEqual } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import cookieSession from "cookie-session";
import type Database from "better-sqlite3";
import { createClient, type Client } from "@libsql/client";
import express, { type RequestHandler } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";

const teamPassword = process.env.APP_PASSWORD;
const sessionSecret = process.env.SESSION_SECRET;

if (!teamPassword || teamPassword.length < 12) {
  throw new Error("Set APP_PASSWORD to a team password of at least 12 characters.");
}

if (!sessionSecret || sessionSecret.length < 32) {
  throw new Error("Set SESSION_SECRET to a random value of at least 32 characters.");
}

const expectedPasswordBuffer = Buffer.from(teamPassword);
const databaseUrl = process.env.DATABASE_URL?.trim();
const databaseAuthToken = process.env.DATABASE_AUTH_TOKEN?.trim();

const createTableSql = `
  CREATE TABLE IF NOT EXISTS test_cases (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    module TEXT NOT NULL,
    release TEXT NOT NULL,
    steps TEXT NOT NULL,
    expected_result TEXT NOT NULL,
    priority TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'not-run',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )
`;

type SqlArg = string | number | null | Uint8Array;
let remoteClient: Client | null = null;
let localDb: Database.Database | null = null;

const databaseReady = (async () => {
  if (databaseUrl) {
    remoteClient = createClient({ url: databaseUrl, authToken: databaseAuthToken });
    await remoteClient.execute(createTableSql);
  } else {
    const { default: DatabaseImpl } = await import("better-sqlite3");
    const defaultPath =
      process.env.NODE_ENV === "production" || process.env.VERCEL
        ? "/tmp/testnest.sqlite"
        : "./data/testnest.sqlite";
    const databasePath = resolve(process.env.DATABASE_PATH ?? defaultPath);
    mkdirSync(dirname(databasePath), { recursive: true });
    localDb = new DatabaseImpl(databasePath);
    localDb.pragma("journal_mode = WAL");
    localDb.exec(createTableSql);
  }
})();

async function dbAll(sql: string, args: SqlArg[] = []): Promise<CaseRow[]> {
  await databaseReady;
  if (remoteClient) {
    const result = await remoteClient.execute({ sql, args });
    return result.rows as unknown as CaseRow[];
  }
  return localDb!.prepare(sql).all(...args) as CaseRow[];
}

async function dbGet(sql: string, args: SqlArg[] = []): Promise<CaseRow | undefined> {
  await databaseReady;
  if (remoteClient) {
    const result = await remoteClient.execute({ sql, args });
    return result.rows[0] as unknown as CaseRow | undefined;
  }
  return localDb!.prepare(sql).get(...args) as CaseRow | undefined;
}

async function dbRun(sql: string, args: SqlArg[] = []): Promise<number> {
  await databaseReady;
  if (remoteClient) {
    const result = await remoteClient.execute({ sql, args });
    return Number(result.rowsAffected);
  }
  return localDb!.prepare(sql).run(...args).changes;
}

const app = express();
app.set("trust proxy", 1);
app.use(express.json({ limit: "32kb" }));
app.use(
  cookieSession({
    name: "testnest_session",
    keys: [sessionSecret],
    maxAge: 7 * 24 * 60 * 60 * 1000,
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
  }),
);

const requireAuth: RequestHandler = (request, response, next) => {
  if (request.session?.authenticated) {
    next();
    return;
  }
  response.status(401).json({ error: "Please sign in to continue." });
};

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
});

const caseSchema = z.object({
  title: z.string().trim().min(3).max(120),
  module: z.string().trim().min(2).max(80),
  release: z.string().trim().min(1).max(40),
  steps: z.string().trim().min(3).max(4000),
  expectedResult: z.string().trim().min(3).max(2000),
  priority: z.enum(["low", "medium", "high"]),
});

const statusSchema = z.object({
  status: z.enum(["not-run", "passed", "failed"]),
});

type CaseRow = {
  id: string;
  title: string;
  module: string;
  release: string;
  steps: string;
  expected_result: string;
  priority: "low" | "medium" | "high";
  status: "not-run" | "passed" | "failed";
  created_at: string;
  updated_at: string;
};

function formatCase(row: CaseRow) {
  return {
    id: row.id,
    title: row.title,
    module: row.module,
    release: row.release,
    steps: row.steps,
    expectedResult: row.expected_result,
    priority: row.priority,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function paramId(value: string | string[]): string {
  return Array.isArray(value) ? (value[0] ?? "") : value;
}

function passwordMatches(candidate: unknown): boolean {
  if (typeof candidate !== "string") return false;
  const candidateBuffer = Buffer.from(candidate);
  return (
    candidateBuffer.length === expectedPasswordBuffer.length &&
    timingSafeEqual(candidateBuffer, expectedPasswordBuffer)
  );
}

app.get("/api/session", (request, response) => {
  response.json({ authenticated: Boolean(request.session?.authenticated) });
});

app.post("/api/login", loginLimiter, (request, response) => {
  if (!passwordMatches(request.body?.password)) {
    response.status(401).json({ error: "That password didn't work. Please try again." });
    return;
  }

  request.session = { authenticated: true };
  response.json({ authenticated: true });
});

app.post("/api/logout", requireAuth, (request, response) => {
  request.session = null;
  response.status(204).end();
});

app.get("/api/cases", requireAuth, async (_request, response) => {
  const rows = await dbAll("SELECT * FROM test_cases ORDER BY updated_at DESC");
  response.json(rows.map(formatCase));
});

app.post("/api/cases", requireAuth, async (request, response) => {
  const parsed = caseSchema.safeParse(request.body);
  if (!parsed.success) {
    response.status(400).json({ error: "Please check the fields and try again." });
    return;
  }

  const now = new Date().toISOString();
  const testCase = { id: randomUUID(), ...parsed.data };
  await dbRun(
    `INSERT INTO test_cases
      (id, title, module, release, steps, expected_result, priority, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'not-run', ?, ?)`,
    [
      testCase.id,
      testCase.title,
      testCase.module,
      testCase.release,
      testCase.steps,
      testCase.expectedResult,
      testCase.priority,
      now,
      now,
    ],
  );

  const row = await dbGet("SELECT * FROM test_cases WHERE id = ?", [testCase.id]);
  response.status(201).json(formatCase(row!));
});

app.put("/api/cases/:id", requireAuth, async (request, response) => {
  const parsed = caseSchema.safeParse(request.body);
  if (!parsed.success) {
    response.status(400).json({ error: "Please check the fields and try again." });
    return;
  }

  const changes = await dbRun(
    `UPDATE test_cases
     SET title = ?, module = ?, release = ?, steps = ?, expected_result = ?, priority = ?, updated_at = ?
     WHERE id = ?`,
    [
      parsed.data.title,
      parsed.data.module,
      parsed.data.release,
      parsed.data.steps,
      parsed.data.expectedResult,
      parsed.data.priority,
      new Date().toISOString(),
      paramId(request.params.id),
    ],
  );

  if (changes === 0) {
    response.status(404).json({ error: "That test case could not be found." });
    return;
  }

  const row = await dbGet("SELECT * FROM test_cases WHERE id = ?", [paramId(request.params.id)]);
  response.json(formatCase(row!));
});

app.patch("/api/cases/:id/status", requireAuth, async (request, response) => {
  const parsed = statusSchema.safeParse(request.body);
  if (!parsed.success) {
    response.status(400).json({ error: "Choose a valid test result." });
    return;
  }

  const changes = await dbRun(
    "UPDATE test_cases SET status = ?, updated_at = ? WHERE id = ?",
    [parsed.data.status, new Date().toISOString(), paramId(request.params.id)],
  );

  if (changes === 0) {
    response.status(404).json({ error: "That test case could not be found." });
    return;
  }

  const row = await dbGet("SELECT * FROM test_cases WHERE id = ?", [paramId(request.params.id)]);
  response.json(formatCase(row!));
});

app.delete("/api/cases/:id", requireAuth, async (request, response) => {
  const changes = await dbRun("DELETE FROM test_cases WHERE id = ?", [paramId(request.params.id)]);

  if (changes === 0) {
    response.status(404).json({ error: "That test case could not be found." });
    return;
  }

  response.status(204).end();
});

if (process.env.NODE_ENV === "production") {
  const webRoot = resolve("dist");
  app.use(express.static(webRoot));
  app.get(/^(?!\/api\/).*/, (_request, response) => {
    response.sendFile(resolve(webRoot, "index.html"));
  });
}

function closeDatabase() {
  localDb?.close();
  void remoteClient?.close();
}

export { app, closeDatabase };
