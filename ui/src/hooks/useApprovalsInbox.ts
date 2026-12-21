import { useQuery } from "@tanstack/react-query";
import { approvalsApi } from "../api/approvals";
import { queryKeys } from "../lib/queryKeys";

/** The cross-company approvals inbox (Aspireco). One cache entry shared by the page, the side panel and the nav badge. */
export function useApprovalsInbox() {
  return useQuery({
    queryKey: queryKeys.approvals.inbox,
    queryFn: () => approvalsApi.inbox(),
    refetchInterval: 30_000,
  });
}
