import { defineConfig } from "greenly";

export default defineConfig({
  name: "Azerbaijan GitHub Community — Website",
  checks: [
    { name: "TypeScript", command: "pnpm tsc --noEmit --incremental false" },
    { name: "Oxfmt", command: "pnpm fmt:check", onFail: "pnpm fmt" },
    { name: "Oxlint", command: "pnpm lint" },
    { name: "Prisma", command: "pnpm prisma db verify", when: ["local", "agent"] },
    { name: "Vitest", command: "pnpm test" },
  ],
});
