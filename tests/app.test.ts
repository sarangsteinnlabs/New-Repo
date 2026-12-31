import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Server } from "node:http";

const temporaryDirectory = mkdtempSync(join(tmpdir(), "testnest-"));
process.env.APP_PASSWORD = "testnest-team-password";
process.env.SESSION_SECRET = "test-secret-that-is-long-enough-to-sign-cookies";
process.env.DATABASE_PATH = join(temporaryDirectory, "cases.sqlite");

const { app, closeDatabase } = await import("../server/app");
let server: Server;
let baseUrl: string;

before(async () => {
  server = app.listen(0);
  await new Promise<void>((resolve, reject) => {
    server.once("listening", resolve);
    server.once("error", reject);
  });
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  baseUrl = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
  closeDatabase();
  rmSync(temporaryDirectory, { recursive: true, force: true });
});

test("team sign-in unlocks shared case creation and result updates", async () => {
  const unauthorized = await fetch(`${baseUrl}/api/cases`);
  assert.equal(unauthorized.status, 401);

  const wrongPassword = await fetch(`${baseUrl}/api/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ password: "not-the-team-password" }),
  });
  assert.equal(wrongPassword.status, 401);

  const login = await fetch(`${baseUrl}/api/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ password: "testnest-team-password" }),
  });
  assert.equal(login.status, 200);
  const cookie = login.headers.getSetCookie().map((value) => value.split(";")[0]).join("; ");

  const invalidCase = await fetch(`${baseUrl}/api/cases`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ title: "x" }),
  });
  assert.equal(invalidCase.status, 400);

  const createCase = await fetch(`${baseUrl}/api/cases`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({
      title: "A teammate can sign in",
      module: "Sign in",
      release: "2.4.0",
      steps: "1. Open the sign in page\n2. Enter a valid password",
      expectedResult: "The home page opens.",
      priority: "high",
    }),
  });
  assert.equal(createCase.status, 201);
  const savedCase = await createCase.json() as { id: string; status: string };
  assert.equal(savedCase.status, "not-run");

  const sharedCases = await fetch(`${baseUrl}/api/cases`, { headers: { cookie } });
  assert.equal(sharedCases.status, 200);
  const cases = await sharedCases.json() as Array<{ id: string }>;
  assert.deepEqual(cases.map(({ id }) => id), [savedCase.id]);

  const markPassed = await fetch(`${baseUrl}/api/cases/${savedCase.id}/status`, {
    method: "PATCH",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ status: "passed" }),
  });
  assert.equal(markPassed.status, 200);
  assert.equal((await markPassed.json() as { status: string }).status, "passed");
});
