import { and } from "@prisma/orm-postgres/orm-client";
import { type NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { revalidateBlogPost } from "@/lib/sync/sync-omicron";
import { db } from "@/prisma/db";

/** Finishes the first-connect review: the ticked posts go live, and later posts appear automatically. */
export async function POST(req: NextRequest) {
  const session = await auth.api.getSession({ headers: req.headers });
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = z.object({ visibleIds: z.array(z.string()) }).safeParse(await req.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "Expected { visibleIds: string[] }" }, { status: 400 });

  const userId = session.user.id;
  const connection = await db.orm.public.OmicronConnection.whereUnique({ userId }).first();
  if (!connection) return NextResponse.json({ error: "No connected account" }, { status: 404 });

  const { visibleIds } = body.data;
  const chosen = db.orm.public.BlogPost.fragment((posts) =>
    posts.where((p) => and(p.userId.eq(userId), p.id.in(visibleIds), p.removedByAdminAt.isNull())),
  );
  const posts = await db.orm.public.BlogPost.with(chosen).select("slug").all();
  await db.transaction(async (tx) => {
    await tx.orm.public.BlogPost.with(chosen).updateAndCount({ removedByAuthorAt: null });
    await tx.orm.public.OmicronConnection.whereUnique({ userId }).updateFirst({ reviewedAt: new Date() });
  });
  for (const post of posts) revalidateBlogPost(post.slug);

  return NextResponse.json({ message: `${posts.length} posts are now on the blog.` });
}
