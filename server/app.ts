import "dotenv/config";
import { randomUUID, timingSafeEqual } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import cookieSession from "cookie-session";
import Database from "better-sqlite3";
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
const databasePath = resolve(process.env.DATABASE_PATH ?? "./data/testnest.sqlite");
mkdirSync(dirname(databasePath), { recursive: true });

const database = new Database(databasePath);
database.pragma("journal_mode = WAL");
database.exec(`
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
`);

const app = express();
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

app.get("/api/cases", requireAuth, (_request, response) => {
  const rows = database
    .prepare("SELECT * FROM test_cases ORDER BY updated_at DESC")
    .all() as CaseRow[];
  response.json(rows.map(formatCase));
});

app.post("/api/cases", requireAuth, (request, response) => {
  const parsed = caseSchema.safeParse(request.body);
  if (!parsed.success) {
    response.status(400).json({ error: "Please check the fields and try again." });
    return;
  }

  const now = new Date().toISOString();
  const testCase = { id: randomUUID(), ...parsed.data };
  database
    .prepare(
      `INSERT INTO test_cases
        (id, title, module, release, steps, expected_result, priority, created_at, updated_at)
       VALUES
        (@id, @title, @module, @release, @steps, @expectedResult, @priority, @now, @now)`,
    )
    .run({ ...testCase, now });

  const row = database
    .prepare("SELECT * FROM test_cases WHERE id = ?")
    .get(testCase.id) as CaseRow;
  response.status(201).json(formatCase(row));
});

app.put("/api/cases/:id", requireAuth, (request, response) => {
  const parsed = caseSchema.safeParse(request.body);
  if (!parsed.success) {
    response.status(400).json({ error: "Please check the fields and try again." });
    return;
  }

  const result = database
    .prepare(
      `UPDATE test_cases
       SET title = @title, module = @module, release = @release, steps = @steps,
           expected_result = @expectedResult, priority = @priority, updated_at = @now
       WHERE id = @id`,
    )
    .run({ ...parsed.data, now: new Date().toISOString(), id: request.params.id });

  if (result.changes === 0) {
    response.status(404).json({ error: "That test case could not be found." });
    return;
  }

  const row = database
    .prepare("SELECT * FROM test_cases WHERE id = ?")
    .get(request.params.id) as CaseRow;
  response.json(formatCase(row));
});

app.patch("/api/cases/:id/status", requireAuth, (request, response) => {
  const parsed = statusSchema.safeParse(request.body);
  if (!parsed.success) {
    response.status(400).json({ error: "Choose a valid test result." });
    return;
  }

  const result = database
    .prepare("UPDATE test_cases SET status = ?, updated_at = ? WHERE id = ?")
    .run(parsed.data.status, new Date().toISOString(), request.params.id);

  if (result.changes === 0) {
    response.status(404).json({ error: "That test case could not be found." });
    return;
  }

  const row = database
    .prepare("SELECT * FROM test_cases WHERE id = ?")
    .get(request.params.id) as CaseRow;
  response.json(formatCase(row));
});

app.delete("/api/cases/:id", requireAuth, (request, response) => {
  const result = database
    .prepare("DELETE FROM test_cases WHERE id = ?")
    .run(request.params.id);

  if (result.changes === 0) {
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
  database.close();
}

export { app, closeDatabase };
