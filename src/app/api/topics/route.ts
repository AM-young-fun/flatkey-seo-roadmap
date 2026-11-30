import { researchReadAccess } from "@/lib/services/seo-research-read";
import { Prisma, TopicType } from "@prisma/client";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDemoDashboard } from "@/lib/demo-data";
import { isDatabaseConfigured } from "@/lib/env";
import { normalizeKeywordText } from "@/lib/keyword-relevance";
import { prisma } from "@/lib/prisma";
import { isGrowthTopicPlaceholder } from "@/lib/seo-growth-markets";
import { WorkflowError } from "@/lib/seo-workflow-state";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const createTopicSchema = z.object({
  siteDomain: z.enum(["flatkey.ai", "rackrate.org", "modelfit.cc"]).default("flatkey.ai"),
  text: z.string().trim().min(1).max(220),
  type: z.enum(["MAIN", "SUB_TOPIC"]).default("MAIN"),
  parentId: z.string().trim().min(1).nullable().optional(),
  createOnly: z.literal(true).optional(),
});

async function createFlatkeyMainTopic(request: Request, payload: z.infer<typeof createTopicSchema>) {
  const { authorizeWorkflow, workflowErrorResponse, workflowHeaders } = await import("@/lib/seo-workflow-http");
  const siteDomain = "flatkey.ai";
  try {
    const auth = await authorizeWorkflow(request, true);
    if (auth.actor !== "human" || auth.localPreview) {
      throw new WorkflowError("human_topic_creation_required", "正式话题登记需要真实登录会话", 403);
    }
    if (payload.siteDomain !== siteDomain || payload.type !== "MAIN" || payload.parentId
      || isGrowthTopicPlaceholder(payload.text) || payload.text === "协作表新增目标") {
      throw new WorkflowError("invalid_main_topic_scope", "请输入非占位的 Flatkey 主话题，不填写父话题", 400);
    }
    const result = await prisma.$transaction(async transaction => {
      await transaction.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`seo-import:${siteDomain}`}))`;
      const site = await transaction.seoSite.findUnique({ where: { domain: siteDomain }, select: { active: true } });
      if (!site?.active) throw new WorkflowError("topic_site_unavailable", "Flatkey 正式站点未启用", 422);
      const name = normalizeKeywordText(payload.text);
      const names = await transaction.topic.findMany({ select: { id: true, text: true } });
      const matches = names.filter(topic => normalizeKeywordText(topic.text) === name);
      if (matches.length > 1 || matches.length === 1 && matches[0].text !== payload.text) {
        throw new WorkflowError("topic_name_conflict", "存在写法相近的话题，请核对现有正式名称", 409);
      }
      const created = matches.length === 0;
      const { id } = matches[0] ?? await transaction.topic.create({
        data: { text: payload.text, type: TopicType.MAIN, parentId: null, active: true },
        select: { id: true },
      });
      if (created) await transaction.siteTopic.create({ data: { siteDomain, topicId: id } });
      const topic = await transaction.topic.findUnique({
        where: { id },
        select: { id: true, text: true, active: true, type: true, parentId: true,
          sites: { where: { siteDomain }, select: { siteDomain: true } } },
      });
      if (!topic || topic.text !== payload.text || !topic.active || topic.type !== TopicType.MAIN
        || topic.parentId !== null || !topic.sites.some(site => site.siteDomain === siteDomain)) {
        throw new WorkflowError("topic_name_conflict", "同名话题不是 Flatkey 的已启用主话题，请沿原记录核对", 409);
      }
      return { topic, siteDomain, created, readbackVerified: true };
    });
    if (result.created) await (await import("@/lib/services/display-change")).displayDataChanged();
    return NextResponse.json(result, { status: result.created ? 201 : 200, headers: workflowHeaders });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return workflowErrorResponse(new WorkflowError("topic_name_conflict", "同名话题已变化，请重新核对该名称", 409));
    }
    return workflowErrorResponse(error);
  }
}

export async function GET(request: Request) {
  const research = await researchReadAccess(request);
  if (research instanceof Response) return research;
  if (!isDatabaseConfigured()) {
    return NextResponse.json({
      usingDemoData: true,
      topics: getDemoDashboard().topics
    });
  }

  const topics = await prisma.topic.findMany({
    where: research ? undefined : {
      active: true
    },
    include: research ? { sites: { select: { siteDomain: true } } } : undefined,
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
    topics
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

  const parsed = createTopicSchema.safeParse(await request.json().catch(() => null));

  if (!parsed.success) {
    return NextResponse.json(
      {
        message: "Invalid topic payload"
      },
      {
        status: 400
      }
    );
  }

  const payload = parsed.data;
  if (payload.createOnly) return createFlatkeyMainTopic(request, payload);
  const parentId = payload.type === "SUB_TOPIC" ? payload.parentId ?? null : null;

  if (parentId) {
    const parent = await prisma.topic.findUnique({
      where: {
        id: parentId
      }
    });

    if (!parent) {
      return NextResponse.json(
        {
          message: "Parent topic was not found"
        },
        {
          status: 400
        }
      );
    }

    if (parent.text === payload.text) {
      return NextResponse.json(
        {
          message: "Topic cannot be its own parent"
        },
        {
          status: 400
        }
      );
    }
  }

  const existingTopic = await prisma.topic.findUnique({
    where: {
      text: payload.text
    },
    select: {
      id: true
    }
  });

  const topic = await prisma.$transaction(async (transaction) => {
    const savedTopic = await transaction.topic.upsert({
      where: {
        text: payload.text
      },
      create: {
        text: payload.text,
        type: payload.type as TopicType,
        parentId,
        active: true
      },
      update: {
        type: payload.type as TopicType,
        parentId,
        active: true
      }
    });

    if (parentId) {
      await transaction.topicRelation.upsert({
        where: {
          parentId_childId: {
            parentId,
            childId: savedTopic.id
          }
        },
        create: {
          parentId,
          childId: savedTopic.id
        },
        update: {}
      });
    } else {
      await transaction.topicRelation.deleteMany({
        where: {
          childId: savedTopic.id
        }
      });
    }

    await transaction.siteTopic.upsert({ where: { siteDomain_topicId: { siteDomain: payload.siteDomain, topicId: savedTopic.id } }, create: { siteDomain: payload.siteDomain, topicId: savedTopic.id }, update: {} });
    return savedTopic;
  });

  return NextResponse.json(
    {
      topic,
      created: !existingTopic
    },
    {
      status: existingTopic ? 200 : 201
    }
  );
}
