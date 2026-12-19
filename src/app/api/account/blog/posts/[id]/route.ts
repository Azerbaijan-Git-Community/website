import { type NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { revalidateBlogPost } from "@/lib/sync/sync-omicron";
import { db } from "@/prisma/db";

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: NextRequest, ctx: Ctx) {
  const session = await auth.api.getSession({ headers: req.headers });
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = z.object({ visible: z.boolean() }).safeParse(await req.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "Expected { visible: boolean }" }, { status: 400 });

  const { id } = await ctx.params;
  const posts = db.orm.public.BlogPost;
  const post = await posts.where({ id, userId: session.user.id }).first();
  if (!post) return NextResponse.json({ error: "Post not found" }, { status: 404 });
  if (post.removedByAdminAt) {
    return NextResponse.json({ error: "An admin removed this post from the blog." }, { status: 403 });
  }

  await posts.whereUnique({ id }).updateFirst({ removedByAuthorAt: body.data.visible ? null : new Date() });
  revalidateBlogPost(post.slug);
  return NextResponse.json({ message: body.data.visible ? "Post shown on the blog." : "Post hidden from the blog." });
}
