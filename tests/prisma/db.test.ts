import { afterEach, describe, expect, test, vi } from "vitest";
import { testDb } from "@test/db";

// The shared setup wraps this module, and `vi.resetModules()` doesn't re-evaluate a wrapped original.
vi.unmock("@/prisma/db");

afterEach(() => {
  globalThis.prismaDb = testDb;
  vi.resetModules();
});

// The client is a Proxy that overflows the diff printer, so these compare identities as booleans.
describe("db", () => {
  test("reuses the client cached on globalThis (survives dev hot reloads)", async () => {
    const { db } = await import("@/prisma/db");
    expect(db === testDb).toBe(true);
  });

  test("creates and caches a new client outside production", async () => {
    globalThis.prismaDb = undefined;
    vi.resetModules();
    const { db } = await import("@/prisma/db");
    expect(typeof db.close).toBe("function");
    expect(db === testDb).toBe(false);
    expect(globalThis.prismaDb === db).toBe(true);
  });

  test("does not cache the client on globalThis in production", async () => {
    globalThis.prismaDb = undefined;
    vi.stubEnv("NODE_ENV", "production");
    vi.resetModules();
    const { db } = await import("@/prisma/db");
    expect(typeof db.close).toBe("function");
    expect(globalThis.prismaDb === undefined).toBe(true);
  });
});
