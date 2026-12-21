// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const inbox = vi.hoisted(() => vi.fn());
const approve = vi.hoisted(() => vi.fn());
vi.mock("../api/approvals", () => ({ approvalsApi: { inbox, approve, reject: vi.fn() } }));
vi.mock("./MarkdownBody", () => ({ MarkdownBody: ({ children }: { children: string }) => <div>{children}</div> }));
vi.mock("@/lib/router", () => ({ Link: ({ children, to }: any) => <a href={to}>{children}</a> }));

import { AllApprovalsList } from "./AllApprovalsList";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const base = {
  type: "request_board_approval", status: "pending", payload: {}, createdAt: new Date().toISOString(),
  company: { id: "c1", name: "Norpex", issuePrefix: "NOR" }, requesterAgentName: "Mail Agent",
  live: true, issue: { id: "i1", identifier: "NOR-7", title: "t" }, decidedBy: null, decidedAt: null,
};

async function render() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const el = document.createElement("div");
  document.body.appendChild(el);
  const root = createRoot(el);
  await act(async () => { root.render(<QueryClientProvider client={client}><AllApprovalsList /></QueryClientProvider>); });
  for (let i = 0; i < 20 && el.textContent?.includes("Loading"); i++) {
    await act(async () => { await new Promise((r) => setTimeout(r, 5)); });
  }
  return { el, root };
}

describe("AllApprovalsList", () => {
  beforeEach(() => {
    inbox.mockResolvedValue({
      pending: [
        { ...base, id: "a1", card: { body: "Send mail to Sam", createdAt: "x" } },
        { ...base, id: "a2", card: null },
      ],
      expired: [{ ...base, id: "e1", status: "pending", live: false, card: { body: "Old mail", createdAt: "x" } }],
      recent: [{ ...base, id: "r1", status: "approved", decidedBy: "auto", decidedAt: new Date().toISOString(), card: { body: "Done mail", createdAt: "x" } }],
    });
  });
  afterEach(() => { document.body.innerHTML = ""; vi.clearAllMocks(); });

  it("lists pending cards, disables Approve while the preview is missing, and keeps the other sections collapsed", async () => {
    const { el, root } = await render();
    expect(el.textContent).toContain("Waiting for you (2)");
    expect(el.textContent).toContain("Expired (1)");
    expect(el.textContent).toContain("Done in the last 48 hours (1)");
    expect(el.textContent).toContain("Send mail to Sam");
    expect(el.textContent).toContain("Preparing the preview");
    expect(el.textContent).not.toContain("Old mail");
    expect(el.textContent).not.toContain("Done mail");
    const cards = el.querySelectorAll('[data-testid="approval-pending"]');
    const buttons = (card: Element) => [...card.querySelectorAll("button")].filter((b) => /Approve|Reject/.test(b.textContent ?? ""));
    const [approveWithCard, rejectWithCard] = buttons(cards[0]!);
    const [approveNoCard, rejectNoCard] = buttons(cards[1]!);
    expect((approveWithCard as HTMLButtonElement).disabled).toBe(false);
    expect((approveNoCard as HTMLButtonElement).disabled).toBe(true);
    expect((rejectNoCard as HTMLButtonElement).disabled).toBe(false);
    expect((rejectWithCard as HTMLButtonElement).disabled).toBe(false);
    act(() => root.unmount());
  });

  it("an agent's own board request has no card: it shows its own summary and can be approved at once", async () => {
    inbox.mockResolvedValue({
      pending: [{ ...base, id: "b1", live: null, card: null, payload: { title: "Approve Canpar booking", summary: "Pickup Dec 4 from Omcan" } }],
      expired: [], recent: [],
    });
    const { el, root } = await render();
    expect(el.textContent).not.toContain("Preparing the preview");
    expect(el.textContent).toContain("Approve Canpar booking");
    expect(el.textContent).toContain("Pickup Dec 4 from Omcan");
    const card = el.querySelector('[data-testid="approval-pending"]')!;
    const approve = [...card.querySelectorAll("button")].find((b) => b.textContent === "Approve") as HTMLButtonElement;
    expect(approve.disabled).toBe(false);
    act(() => root.unmount());
  });

  it("shows expired and done items once their sections are opened", async () => {
    const { el, root } = await render();
    const toggle = (label: string) => [...el.querySelectorAll("button")].find((b) => b.textContent?.includes(label))!;
    await act(async () => { toggle("Expired").click(); toggle("Done in the last").click(); });
    expect(el.textContent).toContain("These expired before anyone approved them");
    expect(el.textContent).toContain("Old mail");
    expect(el.textContent).toContain("Approved by auto");
    expect(el.textContent).toContain("Done mail");
    act(() => root.unmount());
  });

  it("shows the server's message when an approval is refused", async () => {
    approve.mockRejectedValue(new Error("This action expired before it was approved"));
    const { el, root } = await render();
    const btn = [...el.querySelectorAll('[data-testid="approval-pending"]')[0]!.querySelectorAll("button")].find((b) => b.textContent === "Approve")!;
    await act(async () => { btn.click(); });
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(el.textContent).toContain("This action expired before it was approved");
    act(() => root.unmount());
  });
});
