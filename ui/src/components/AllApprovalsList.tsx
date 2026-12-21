import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "@/lib/router";
import { approvalsApi, type ApprovalInboxItem } from "../api/approvals";
import { useApprovalsInbox } from "../hooks/useApprovalsInbox";
import { MarkdownBody } from "./MarkdownBody";
import { ApprovalPayloadRenderer } from "./ApprovalPayload";
import { Button } from "@/components/ui/button";
import { timeAgo } from "../lib/timeAgo";
import { cn } from "../lib/utils";

const CLAMP_STYLE = {
  display: "-webkit-box",
  WebkitLineClamp: 14,
  WebkitBoxOrient: "vertical",
  overflow: "hidden",
} as const;

function approvalTitle(item: ApprovalInboxItem): string {
  const payload = (item.payload ?? {}) as Record<string, unknown>;
  const title = payload.title ?? payload.summary ?? payload.tool;
  return typeof title === "string" && title ? title : item.type.replace(/_/g, " ");
}

function firstLine(text: string): string {
  const line = text.split("\n").map((l) => l.trim()).find((l) => l.length > 0) ?? "";
  return line.replace(/^[#>*\-\s]+/, "").replace(/\*\*/g, "");
}

function ItemHeader({ item }: { item: ApprovalInboxItem }) {
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
      <span className="rounded bg-muted px-1.5 py-0.5 font-medium text-foreground">{item.company.name}</span>
      {item.requesterAgentName ? <span>{item.requesterAgentName}</span> : null}
      <span>{timeAgo(item.createdAt)}</span>
      {item.issue?.identifier ? (
        <Link
          to={`/${item.company.issuePrefix}/issues/${item.issue.identifier}`}
          className="underline-offset-2 hover:underline"
          title={item.issue.title}
        >
          {item.issue.identifier}
        </Link>
      ) : null}
    </div>
  );
}

function CardBody({ body, compact }: { body: string; compact?: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const long = body.split("\n").length > 14 || body.length > 1200;
  return (
    <div className={cn("text-sm", compact ? "mt-1.5" : "mt-2")}>
      <div style={expanded ? undefined : CLAMP_STYLE}>
        <MarkdownBody>{body}</MarkdownBody>
      </div>
      {long ? (
        <button type="button" className="mt-1 text-xs text-muted-foreground underline" onClick={() => setExpanded((v) => !v)}>
          {expanded ? "Show less" : "Show all"}
        </button>
      ) : null}
    </div>
  );
}

function PendingCard({ item, compact }: { item: ApprovalInboxItem; compact?: boolean }) {
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const decide = useMutation({
    mutationFn: (decision: "approve" | "reject") =>
      decision === "approve" ? approvalsApi.approve(item.id) : approvalsApi.reject(item.id),
    onSuccess: () => setError(null),
    onError: (err: unknown) => setError(err instanceof Error ? err.message : "Could not record the decision"),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ["approvals"] });
    },
  });
  // A held tool action (live is not null) waits for Hermes' card: its send is refused until the
  // draft is stamped, which happens with the card. Any other approval (an agent's own board request)
  // never gets a card, so it shows its own payload and can be decided at once (2026-12-21 fix).
  const isToolAction = item.live !== null;
  const waitingForCard = isToolAction && !item.card;
  return (
    <li className={cn("rounded-lg border border-border bg-card", compact ? "p-2.5" : "p-4")} data-testid="approval-pending">
      <ItemHeader item={item} />
      {item.card ? null : <div className="mt-1 text-sm font-medium">{approvalTitle(item)}</div>}
      {item.card ? (
        <CardBody body={item.card.body} compact={compact} />
      ) : waitingForCard ? (
        <p className="mt-2 text-sm text-muted-foreground">Preparing the preview…</p>
      ) : (
        <div className={cn("text-sm", compact ? "mt-1.5" : "mt-2")} data-testid="approval-payload">
          <ApprovalPayloadRenderer type={item.type} payload={(item.payload ?? {}) as Record<string, unknown>} hidePrimaryTitle />
        </div>
      )}
      {error ? <p role="alert" className="mt-2 text-sm text-destructive">{error}</p> : null}
      <div className="mt-3 flex gap-2">
        <Button size="sm" disabled={waitingForCard || decide.isPending} onClick={() => decide.mutate("approve")}>
          Approve
        </Button>
        <Button size="sm" variant="outline" disabled={decide.isPending} onClick={() => decide.mutate("reject")}>
          Reject
        </Button>
      </div>
    </li>
  );
}

function Section({
  title,
  count,
  defaultOpen,
  note,
  children,
}: {
  title: string;
  count: number;
  defaultOpen: boolean;
  note?: string;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section>
      <button
        type="button"
        className="flex w-full items-center gap-2 py-1 text-left text-sm font-semibold"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <span aria-hidden>{open ? "▾" : "▸"}</span>
        {title} ({count})
      </button>
      {open ? (
        <div className="mt-2">
          {note ? <p className="mb-2 text-xs text-muted-foreground">{note}</p> : null}
          {children}
        </div>
      ) : null}
    </section>
  );
}

export function AllApprovalsList({ compact = false }: { compact?: boolean }) {
  const { data, isLoading, error } = useApprovalsInbox();
  if (isLoading) return <p className="text-sm text-muted-foreground">Loading approvals…</p>;
  if (error || !data) return <p role="alert" className="text-sm text-destructive">Could not load approvals.</p>;
  const gap = compact ? "space-y-3" : "space-y-6";
  return (
    <div className={gap}>
      <Section title="Waiting for you" count={data.pending.length} defaultOpen>
        {data.pending.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing is waiting for you.</p>
        ) : (
          <ul className="space-y-3">
            {data.pending.map((item) => <PendingCard key={item.id} item={item} compact={compact} />)}
          </ul>
        )}
      </Section>
      <Section
        title="Expired"
        count={data.expired.length}
        defaultOpen={false}
        note="These expired before anyone approved them. The agent asks again if it still needs to."
      >
        <ul className="space-y-2">
          {data.expired.map((item) => (
            <li key={item.id} className="rounded border border-border p-2" data-testid="approval-expired">
              <ItemHeader item={item} />
              <div className="mt-1 text-sm">{item.card ? firstLine(item.card.body) : approvalTitle(item)}</div>
            </li>
          ))}
        </ul>
      </Section>
      <Section title="Done in the last 48 hours" count={data.recent.length} defaultOpen={false}>
        <ul className="space-y-2">
          {data.recent.map((item) => (
            <li key={item.id} className="rounded border border-border p-2" data-testid="approval-recent">
              <ItemHeader item={item} />
              <div className="mt-1 text-xs font-medium">
                {item.status === "approved" ? "Approved" : "Rejected"} by {item.decidedBy === "auto" ? "auto" : "you"}
                {item.decidedAt ? ` · ${timeAgo(item.decidedAt)}` : ""}
              </div>
              {item.card ? <CardBody body={item.card.body} compact /> : <div className="mt-1 text-sm">{approvalTitle(item)}</div>}
            </li>
          ))}
        </ul>
      </Section>
    </div>
  );
}
