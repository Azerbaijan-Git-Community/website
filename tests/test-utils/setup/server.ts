import { beforeEach } from "vitest";
import { resetDb, testDb } from "../db";
import "./shared";

// `src/prisma/db.ts` reuses `globalThis.prismaDb` when present, so app code picks up the PGlite client.
globalThis.prismaDb = testDb;

beforeEach(() => resetDb());
