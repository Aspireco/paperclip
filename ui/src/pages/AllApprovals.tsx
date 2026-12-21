import { useEffect } from "react";
import { useBreadcrumbs } from "../context/BreadcrumbContext";
import { AllApprovalsList } from "../components/AllApprovalsList";

export function AllApprovals() {
  const { setBreadcrumbs } = useBreadcrumbs();
  useEffect(() => {
    setBreadcrumbs([{ label: "All approvals" }]);
  }, [setBreadcrumbs]);
  return (
    <div className="mx-auto max-w-3xl">
      <AllApprovalsList />
    </div>
  );
}
