import { execFile } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import type { TestProject } from "vitest/node";

declare module "vitest" {
  export interface ProvidedContext {
    dbSnapshotPath: string;
  }
}

// Apply the migrations to a PGlite snapshot once per run, so tests see what production gets; loading it skips `initdb` (~1.3s) in every test file.
export default async function setup(project: TestProject) {
  const pglite = new PGlite();
  const server = new PGLiteSocketServer({ db: pglite, port: 0 });
  await server.start();

  // Async on purpose: PGlite answers the CLI from this process, so a blocking exec would deadlock.
  const prismaCli = join(dirname(createRequire(import.meta.url).resolve("prisma/package.json")), "dist/prisma.js");
  await promisify(execFile)(
    process.execPath,
    [
      prismaCli,
      "db",
      "migrate",
      "--db",
      `postgresql://postgres@${server.getServerConn()}/postgres`,
      "--no-advance-ref",
    ],
    { env: { ...process.env, CI: "true", PRISMA_HIDE_UPDATE_MESSAGE: "1" } },
  );

  await server.stop();
  const snapshot = await pglite.dumpDataDir("none");
  await pglite.close();

  const dir = mkdtempSync(join(tmpdir(), "vitest-pglite-"));
  const dbSnapshotPath = join(dir, "snapshot.tar");
  writeFileSync(dbSnapshotPath, Buffer.from(await snapshot.arrayBuffer()));
  project.provide("dbSnapshotPath", dbSnapshotPath);

  return () => rmSync(dir, { recursive: true, force: true });
}
