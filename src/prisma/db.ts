import postgres from "@prisma/orm-postgres/runtime";
import { contractFromJson } from "@prisma/orm-postgres/static";
import type { Contract } from "./contract.d";
import contractJson from "./contract.json" with { type: "json" };

const createDb = () => postgres({ contract: contractFromJson<Contract>(contractJson), url: process.env.DATABASE_URL });

declare global {
  // Reuses one pool across dev hot reloads instead of opening a new one per reload
  var prismaDb: ReturnType<typeof createDb> | undefined;
}

export const db = globalThis.prismaDb ?? createDb();

if (process.env.NODE_ENV !== "production") globalThis.prismaDb = db;
