import type * as NextCache from "next/cache";
import { afterAll, afterEach, beforeEach, vi } from "vitest";
import { server } from "../msw";

// `cacheLife`/`cacheTag` throw outside a real Next "use cache" render, and `revalidateTag`/`updateTag`
// need a request store. Everything else in `next/cache` stays real; tests assert on their calls.
vi.mock(import("next/cache"), async (importOriginal) => ({
  ...(await importOriginal()),
  // Accepts every overload (profile name or inline profile).
  cacheLife: vi.fn<(profile: string | object) => void>(),
  cacheTag: vi.fn<typeof NextCache.cacheTag>(),
  revalidateTag: vi.fn<typeof NextCache.revalidateTag>(),
  updateTag: vi.fn<typeof NextCache.updateTag>(),
}));

// Importing Prisma costs ~0.5s per file, so only files whose code reaches the client start a database.
// The client itself stays real. After `vi.resetModules()` the running database is kept.
vi.mock(import("@/prisma/db"), async (importOriginal) => {
  if (!globalThis.resetTestDb) await import("../db");
  return importOriginal();
});
beforeEach(() => globalThis.resetTestDb?.());

/** Rebuilds a Node-realm value with this VM context's Object, Array and Date. */
function toVmRealm(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(toVmRealm);
  if (value instanceof Object) return value;
  if (Object.prototype.toString.call(value) === "[object Date]") return new Date(Number(value));
  if (typeof value === "object" && value !== null) {
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, toVmRealm(entry)]));
  }
  return value;
}

// The VM context reuses Node's `structuredClone`, so its copies fail Prisma's `proto === Object.prototype` check.
const nodeStructuredClone = globalThis.structuredClone;
globalThis.structuredClone = <T>(value: T, options?: StructuredSerializeOptions): T =>
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  toVmRealm(nodeStructuredClone(value, options)) as T;

// Listen before any test module loads: some clients (e.g. better-auth) capture `fetch` at import time.
server.listen({ onUnhandledFrame: "error" });
afterEach(() => server.resetHandlers());
afterAll(() => server.close());
