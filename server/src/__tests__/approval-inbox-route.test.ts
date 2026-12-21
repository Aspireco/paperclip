// Aspireco: GET /approvals/inbox is one screen across every company the board user can open.
import express from "express";
import request from "supertest";
import { getTableName } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { hoistModuleGraph } from "./helpers/hoist-module-graph.js";

const mockAccessService = vi.hoisted(() => ({ decide: vi.fn() }));
const mockApprovalService = vi.hoisted(() => ({ getById: vi.fn(), resubmit: vi.fn() }));
const stub = vi.hoisted(() => ({
  approvalService: () => mockApprovalService,
  heartbeatService: () => ({ wakeup: vi.fn() }),
  issueApprovalService: () => ({}),
  logActivity: vi.fn(),
  secretService: () => ({}),
}));

function registerModuleMocks() {
  vi.doMock("../services/index.js", () => ({ ...stub, accessService: () => mockAccessService }));
}

const routeModules = hoistModuleGraph(registerModuleMocks, async () => {
  const { errorHandler } = await import("../middleware/index.js");
  const { approvalRoutes } = await import("../routes/approvals.js");
  return { errorHandler, approvalRoutes };
});

const HOUR = 3_600_000;
const ago = (h: number) => new Date(Date.now() - h * HOUR);

// Answers every select by table name; approvals is asked twice (open first, then recent).
function fakeDb(tables: Record<string, unknown[][] | unknown[]>) {
  const calls: Record<string, number> = {};
  return {
    select: vi.fn(() => ({
      from: (table: any) => {
        const name = getTableName(table);
        const entry = tables[name] ?? [];
        const n = calls[name] = (calls[name] ?? 0) + 1;
        const rows = name === "approvals" ? ((entry as unknown[][])[n - 1] ?? []) : (entry as unknown[]);
        const chain: any = Promise.resolve(rows);
        for (const m of ["where", "orderBy", "limit"]) chain[m] = () => chain;
        return chain;
      },
    })),
  } as any;
}

const approval = (over: Record<string, unknown>) => ({
  id: "a", companyId: "c1", type: "request_board_approval", status: "pending", requestedByAgentId: "ag1",
  payload: { source: "tool_gateway", actionRequestId: "act-a" }, decidedByUserId: null, decidedAt: null,
  createdAt: ago(1), ...over,
});

async function appFor(actor: Record<string, unknown>, db: any) {
  const { errorHandler, approvalRoutes } = routeModules.value;
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { (req as any).actor = actor; next(); });
  app.use("/api", approvalRoutes(db));
  app.use(errorHandler);
  return app;
}
const board = { type: "board", userId: "john", companyIds: ["c1"], source: "session", isInstanceAdmin: false };

describe("GET /approvals/inbox", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAccessService.decide.mockResolvedValue({ allowed: true });
  });

  it("refuses agents and anonymous callers", async () => {
    const db = fakeDb({});
    expect((await request(await appFor({ type: "agent", agentId: "ag1", companyId: "c1" }, db)).get("/api/approvals/inbox")).status).toBe(403);
    expect((await request(await appFor({ type: "none" }, db)).get("/api/approvals/inbox")).status).toBe(403);
  });

  it("splits live from expired, joins the card, and leaves out companies the user cannot open", async () => {
    const db = fakeDb({
      companies: [
        { id: "c1", name: "Norpex", issuePrefix: "NOR" },
        { id: "c2", name: "Secret Co", issuePrefix: "SEC" },
      ],
      approvals: [
        [
          approval({ id: "live", payload: { source: "tool_gateway", actionRequestId: "act-live", details: { commentId: "cm1" } } }),
          approval({ id: "nocard", payload: { source: "tool_gateway", actionRequestId: "act-nocard" } }),
          approval({ id: "dead", payload: { source: "tool_gateway", actionRequestId: "act-dead" } }),
          approval({ id: "late", payload: { source: "tool_gateway", actionRequestId: "act-late" } }),
          approval({ id: "plain", type: "hire_agent", payload: { name: "x" } }),
          approval({ id: "other-company", companyId: "c2" }),
        ],
        [
          approval({ id: "auto", status: "approved", decidedByUserId: "auto-approver", decidedAt: ago(2), payload: {} }),
          approval({ id: "old", status: "approved", decidedByUserId: "john", decidedAt: ago(60), payload: {} }),
        ],
      ],
      agents: [{ id: "ag1", name: "Mail Agent", companyId: "c1" }],
      approval_comments: [{ id: "cm1", approvalId: "live", body: "**Send** to Sam", createdAt: ago(1) }],
      tool_action_requests: [
        { id: "act-live", approvalId: "live", companyId: "c1", status: "pending", expiresAt: new Date(Date.now() + HOUR) },
        { id: "act-nocard", approvalId: "nocard", companyId: "c1", status: "pending", expiresAt: null },
        { id: "act-dead", approvalId: "dead", companyId: "c1", status: "expired", expiresAt: ago(3) },
        { id: "act-late", approvalId: "late", companyId: "c1", status: "pending", expiresAt: ago(1) },
      ],
      issue_approvals: [{ approvalId: "live", issueId: "i1" }],
      issues: [{ id: "i1", identifier: "NOR-7", title: "Mail Sam" }],
    });
    const res = await request(await appFor(board, db)).get("/api/approvals/inbox");

    expect(res.status).toBe(200);
    const ids = (list: any[]) => list.map((i) => i.id).sort();
    expect(ids(res.body.pending)).toEqual(["live", "nocard", "plain"]);
    expect(ids(res.body.expired)).toEqual(["dead", "late"]);
    expect(ids(res.body.recent)).toEqual(["auto"]);
    const live = res.body.pending.find((i: any) => i.id === "live");
    expect(live.live).toBe(true);
    expect(live.card.body).toBe("**Send** to Sam");
    expect(live.company).toEqual({ id: "c1", name: "Norpex", issuePrefix: "NOR" });
    expect(live.requesterAgentName).toBe("Mail Agent");
    expect(live.issue).toEqual({ id: "i1", identifier: "NOR-7", title: "Mail Sam" });
    expect(res.body.pending.find((i: any) => i.id === "nocard").card).toBeNull();
    expect(res.body.pending.find((i: any) => i.id === "plain").live).toBeNull();
    expect(res.body.recent[0].decidedBy).toBe("auto");
  });

  it("never names an agent from another company", async () => {
    const db = fakeDb({
      companies: [{ id: "c1", name: "Norpex", issuePrefix: "NOR" }],
      approvals: [[approval({ id: "x", requestedByAgentId: "ag9" })], []],
      agents: [{ id: "ag9", name: "Someone Else's Agent", companyId: "c2" }],
      tool_action_requests: [{ id: "act-a", approvalId: "x", companyId: "c1", status: "pending", expiresAt: null }],
    });
    const res = await request(await appFor(board, db)).get("/api/approvals/inbox");
    expect(res.body.pending[0].requesterAgentName).toBeNull();
  });

  it("returns nothing when the user can open no company", async () => {
    const db = fakeDb({ companies: [{ id: "c2", name: "Secret Co", issuePrefix: "SEC" }] });
    const res = await request(await appFor(board, db)).get("/api/approvals/inbox");
    expect(res.body).toEqual({ pending: [], expired: [], recent: [] });
  });
});

// Security review 2026-12-21: a held tool action's approval carries the card the inbox shows
// (payload.details.commentId); a resubmit could repoint it, so it is refused.
describe("POST /approvals/:id/resubmit", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAccessService.decide.mockResolvedValue({ allowed: true });
  });

  it("refuses a held tool action and leaves it untouched", async () => {
    mockApprovalService.getById.mockResolvedValue(approval({ id: "a1", payload: { source: "tool_gateway", actionRequestId: "act-1", details: { commentId: "cm1" } } }));
    const agent = { type: "agent", agentId: "ag1", companyId: "c1", source: "agent_key" };
    const res = await request(await appFor(agent, fakeDb({}))).post("/api/approvals/a1/resubmit").send({ payload: { details: { commentId: "mine" } } });
    expect(res.status).toBe(409);
    expect(res.body.reasonCode).toBe("tool_action_not_resubmittable");
    expect(mockApprovalService.resubmit).not.toHaveBeenCalled();
  });
});
