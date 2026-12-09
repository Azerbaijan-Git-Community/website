import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { cacheTags } from "@/lib/cache-tags";
import { db } from "@/prisma/db";

export type ShowcaseProject = Awaited<ReturnType<typeof getShowcaseProjects>>[number];

export async function getShowcaseProjects() {
  "use cache";
  cacheLife("max");
  cacheTag(cacheTags.showcase);

  return db.orm.public.ShowcaseProject.select(
    "id",
    "repo",
    "submittedBy",
    "banner",
    "links",
    "website",
    "createdAt",
    "stars",
    "forks",
    "openIssues",
    "openPRs",
    "description",
    "homepageUrl",
    "license",
    "language",
    "languageColor",
    "updatedAt",
  )
    .orderBy([(p) => p.createdAt.desc(), (p) => p.id.desc()])
    .all();
}
