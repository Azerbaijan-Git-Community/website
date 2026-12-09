import "dotenv/config";
import { defineConfig, postgres17, postgresDriver } from "@prisma/orm-postgres/config";
import { definePrismaConfig } from "prisma/config";

export default definePrismaConfig({
  orm: defineConfig({
    contract: {
      path: "./prisma/contract.prisma",
      // Supabase runs Postgres 17
      requiredCapabilities: [...postgres17, ...postgresDriver],
    },
    output: "src/prisma",
    migrations: { dir: "prisma/migrations" },
    db: {
      connection: process.env.DIRECT_URL,
    },
  }),
});
