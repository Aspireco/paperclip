import type { Approval, ApprovalComment, Issue } from "@paperclipai/shared";
import { api } from "./client";

export interface ApprovalInboxItem extends Approval {
  company: { id: string; name: string; issuePrefix: string };
  requesterAgentName: string | null;
  card: { body: string; createdAt: string } | null;
  /** True only while the held tool action can still run; null when the approval is not a tool action. */
  live: boolean | null;
  issue: { id: string; identifier: string | null; title: string } | null;
  /** "auto" for an auto-approved item, else the deciding user id; null while undecided. */
  decidedBy: string | null;
}

export interface ApprovalsInbox {
  pending: ApprovalInboxItem[];
  expired: ApprovalInboxItem[];
  recent: ApprovalInboxItem[];
}

export const approvalsApi = {
  inbox: () => api.get<ApprovalsInbox>("/approvals/inbox"),
  list: (companyId: string, status?: string) =>
    api.get<Approval[]>(
      `/companies/${companyId}/approvals${status ? `?status=${encodeURIComponent(status)}` : ""}`,
    ),
  create: (companyId: string, data: Record<string, unknown>) =>
    api.post<Approval>(`/companies/${companyId}/approvals`, data),
  get: (id: string) => api.get<Approval>(`/approvals/${id}`),
  approve: (id: string, decisionNote?: string) =>
    api.post<Approval>(`/approvals/${id}/approve`, { decisionNote }),
  reject: (id: string, decisionNote?: string) =>
    api.post<Approval>(`/approvals/${id}/reject`, { decisionNote }),
  requestRevision: (id: string, decisionNote?: string) =>
    api.post<Approval>(`/approvals/${id}/request-revision`, { decisionNote }),
  resubmit: (id: string, payload?: Record<string, unknown>) =>
    api.post<Approval>(`/approvals/${id}/resubmit`, { payload }),
  listComments: (id: string) => api.get<ApprovalComment[]>(`/approvals/${id}/comments`),
  addComment: (id: string, body: string) =>
    api.post<ApprovalComment>(`/approvals/${id}/comments`, { body }),
  listIssues: (id: string) => api.get<Issue[]>(`/approvals/${id}/issues`),
};
