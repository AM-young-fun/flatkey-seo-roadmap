import { planningKeyword, isSeoKeywordLanguage, isSeoKeywordText, seoKeywordLanguageMessage } from "@/lib/seo-keyword-scope";
import { researchReadAccess } from "@/lib/services/seo-research-read";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDemoDashboard } from "@/lib/demo-data";
import { isDatabaseConfigured } from "@/lib/env";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const createKeywordSchema = z.object({
  country: z.string().optional(),
  siteDomain: z.string().optional(),
  language: z.string().trim().refine(isSeoKeywordLanguage, seoKeywordLanguageMessage),
  text: z.string().trim().min(1).max(160).refine(isSeoKeywordText, seoKeywordLanguageMessage),
  type: z.enum(["MAIN", "LONG_TAIL"]).default("MAIN"),
  topicId: z.string().trim().min(1),
  parentId: z.string().trim().min(1).nullable().optional()
}).refine(row => planningKeyword({ ...row, keyword: row.text }), seoKeywordLanguageMessage);

export async function GET(request: Request) {
  const research = await researchReadAccess(request);
  if (research instanceof Response) return research;
  const keywordIds = new URL(request.url).searchParams.getAll("keywordId");
  const keywordId = keywordIds[0];
  if (keywordIds.length && !research) return NextResponse.json({ message: "Research read key required" }, { status: 401 });
  if (keywordIds.length > 1 || (keywordId !== undefined && !/^[a-zA-Z0-9_.:-]{1,160}$/.test(keywordId))) {
    return NextResponse.json({ message: "Invalid keyword ID" }, { status: 400 });
  }
  if (!isDatabaseConfigured()) {
    return NextResponse.json({
      usingDemoData: true,
      keywords: getDemoDashboard().keywords
    });
  }

  const keywords = await prisma.keyword.findMany({
    where: research ? keywordId === undefined ? undefined : { id: keywordId } : {
      active: true,
      topicId: {
        not: null
      }
    },
    include: {
      topic: true,
      siteLinks: research ? { include: { topicAssignments: { select: { topicId: true } } } } : false
    },
    orderBy: [
      {
        type: "asc"
      },
      {
        text: "asc"
      }
    ]
  });

  return NextResponse.json({
    usingDemoData: false,
    keywords
  }, research ? { headers: research } : undefined);
}

export async function POST(request: Request) {
  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      {
        message: "DATABASE_URL is not configured"
      },
      {
        status: 503
      }
    );
  }

  const parsed = createKeywordSchema.safeParse(await request.json());

  if (!parsed.success) {
    return NextResponse.json(
      { message: parsed.error.issues.some(issue => issue.path[0] === "language" || issue.message === seoKeywordLanguageMessage) ? seoKeywordLanguageMessage : "Invalid keyword payload" },
      {
        status: 400
      }
    );
  }

  const payload = parsed.data;
  const topic = await prisma.topic.findUnique({
    where: {
      id: payload.topicId
    }
  });

  if (!topic) {
    return NextResponse.json(
      {
        message: "Topic was not found"
      },
      {
        status: 400
      }
    );
  }

  const parentId = payload.type === "LONG_TAIL" ? payload.parentId ?? null : null;

  if (parentId) {
    const parent = await prisma.keyword.findUnique({
      where: {
        id: parentId
      }
    });

    if (!parent) {
      return NextResponse.json(
        {
          message: "Parent keyword was not found"
        },
        {
          status: 400
        }
      );
    }

    if (parent.text === payload.text) {
      return NextResponse.json(
        {
          message: "Keyword cannot be its own parent"
        },
        {
          status: 400
        }
      );
    }
  }

  const existingKeyword = await prisma.keyword.findUnique({
    where: {
      text: payload.text
    },
    select: {
      id: true
    }
  });

  const keyword = await prisma.$transaction(async (transaction) => {
    const savedKeyword = await transaction.keyword.upsert({
      where: {
        text: payload.text
      },
      create: {
        text: payload.text,
        type: payload.type,
        topicId: payload.topicId,
        parentId,
        active: true
      },
      update: {
        type: payload.type,
        topicId: payload.topicId,
        parentId,
        active: true
      }
    });

    if (parentId) {
      await transaction.keywordRelation.upsert({
        where: {
          parentId_childId: {
            parentId,
            childId: savedKeyword.id
          }
        },
        create: {
          parentId,
          childId: savedKeyword.id
        },
        update: {}
      });
    } else {
      await transaction.keywordRelation.deleteMany({
        where: {
          childId: savedKeyword.id
        }
      });
    }

    return savedKeyword;
  });

  return NextResponse.json(
    {
      keyword,
      created: !existingKeyword
    },
    {
      status: existingKeyword ? 200 : 201
    }
  );
}
