import { Client } from "@upstash/qstash";

// Runs after `next build`. Schedules use fixed IDs, so re-running updates them in place.
const schedules = [
  { id: "leaderboard-sync", path: "/api/webhooks/leaderboard", cron: "0 * * * *" },
  // Webhooks keep posts current; this catches what they can't report, like an author going private.
  { id: "omicron-reconcile", path: "/api/webhooks/omicron-reconcile", cron: "0 3 * * *" },
];

async function main() {
  const { QSTASH_TOKEN, VERCEL_ENV, NEXT_PUBLIC_BASE_URL, CRON_SECRET } = process.env;

  if (!QSTASH_TOKEN) {
    console.log("[qstash] QSTASH_TOKEN not set, skipping schedule sync");
    return;
  }
  if (VERCEL_ENV && VERCEL_ENV !== "production") {
    console.log(`[qstash] ${VERCEL_ENV} build, skipping`);
    return;
  }

  const baseUrl = new URL(NEXT_PUBLIC_BASE_URL);
  if (["localhost", "127.0.0.1"].includes(baseUrl.hostname)) {
    console.log("[qstash] local URL, skipping");
    return;
  }

  const client = new Client({ baseUrl: "https://qstash-eu-central-1.upstash.io", token: QSTASH_TOKEN });

  for (const { id, path, cron } of schedules) {
    const destination = new URL(path, baseUrl).toString();
    await client.schedules.create({
      scheduleId: id,
      destination,
      cron,
      method: "POST",
      headers: { Authorization: `Bearer ${CRON_SECRET}` },
      redact: { header: ["Authorization"] },
      retries: 2,
    });
    console.log(`[qstash] ${id}: ${cron} -> ${destination}`);
  }
}

main().catch((error: unknown) => console.warn("[qstash] schedule sync failed:", error));
