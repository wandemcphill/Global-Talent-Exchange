import React, { useEffect, useState } from "react";
import {
  AuthorityPolicy,
  DelegatedDecision,
  FinancialThresholds,
  ManagementMode,
  OrgStructure,
  fetchDecisions,
  fetchDelegationPolicy,
  fetchOrgStructure,
  fetchPendingEscalations,
  toggleSuspension,
  updateFinancialThresholds,
  updateManagementMode,
} from "@/lib/clubAuthority";
import { OrganizationalStructureView } from "./OrganizationalStructureView";
import { DelegationActivityMatrix } from "./DelegationActivityMatrix";
import { PendingEscalationsCard } from "./PendingEscalationsCard";
import { DecisionAuditHistory } from "./DecisionAuditHistory";
import { GtexSceneViewport } from "@/lib/3d/GtexSceneViewport";
import {
  Sliders,
  AlertOctagon,
  Users,
  FileCheck,
  History,
  Building,
  CheckCircle,
  DollarSign,
} from "lucide-react";
import { toast } from "sonner";

interface ClubAuthorityPanelProps {
  clubId: string;
}

const MODES: { mode: ManagementMode; label: string; badge: string; desc: string }[] = [
  {
    mode: "hands_on",
    label: "Hands-On",
    badge: "Owner Direct Control",
    desc: "Direct owner control. 0 GTX delegation limits. Owner personally approves every transfer, tactical setting, and expenditure.",
  },
  {
    mode: "balanced",
    label: "Balanced",
    badge: "Standard Hierarchy",
    desc: "Premier League hierarchy. 25,000 GTX recruitment cap, 10,000 GTX ops cap. Executive staff operate autonomously within thresholds.",
  },
  {
    mode: "delegating",
    label: "Delegating",
    badge: "Executive Chairman",
    desc: "Continental European model. High 100,000 GTX recruitment cap. Fully empowered General Manager and Sporting Director.",
  },
  {
    mode: "custom",
    label: "Custom",
    badge: "Bespoke Governance",
    desc: "Fine-grained per-activity authority, custom thresholds, and bespoke approval requirements.",
  },
];

export const ClubAuthorityPanel: React.FC<ClubAuthorityPanelProps> = ({ clubId }) => {
  const [policy, setPolicy] = useState<AuthorityPolicy | null>(null);
  const [orgStructure, setOrgStructure] = useState<OrgStructure | null>(null);
  const [escalations, setEscalations] = useState<DelegatedDecision[]>([]);
  const [decisions, setDecisions] = useState<DelegatedDecision[]>([]);
  const [activeTab, setActiveTab] = useState<"org" | "matrix" | "escalations" | "audit">("org");

  const [loading, setLoading] = useState<boolean>(true);
  const [switchingMode, setSwitchingMode] = useState<boolean>(false);
  const [suspending, setSuspending] = useState<boolean>(false);

  const [thresholds, setThresholds] = useState<FinancialThresholds | null>(null);
  const [savingThresholds, setSavingThresholds] = useState<boolean>(false);

  const [boardroomScene, setBoardroomScene] = useState<"boardroom_meeting" | "boardroom_clash">(
    "boardroom_meeting"
  );
  const [show3DSuite, setShow3DSuite] = useState<boolean>(true);

  const loadAllData = async () => {
    try {
      setLoading(true);
      const [pol, org, esc, dec] = await Promise.all([
        fetchDelegationPolicy(clubId),
        fetchOrgStructure(clubId),
        fetchPendingEscalations(clubId),
        fetchDecisions(clubId, 40),
      ]);
      setPolicy(pol);
      setThresholds(pol.financial_thresholds);
      setOrgStructure(org);
      setEscalations(esc.escalations);
      setDecisions(dec.decisions);
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || "Failed to load club authority data");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (clubId) {
      loadAllData();
    }
  }, [clubId]);

  const handleModeSwitch = async (mode: ManagementMode) => {
    if (policy?.is_suspended) {
      toast.error("Cannot change mode while delegation is suspended");
      return;
    }
    setSwitchingMode(true);
    try {
      const updated = await updateManagementMode(clubId, mode);
      setPolicy(updated);
      setThresholds(updated.financial_thresholds);
      toast.success(`Club governance mode switched to ${mode.replace(/_/g, " ")}.`);
      const org = await fetchOrgStructure(clubId);
      setOrgStructure(org);
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || "Failed to change governance mode");
    } finally {
      setSwitchingMode(false);
    }
  };

  const handleToggleSuspension = async () => {
    setSuspending(true);
    try {
      const isCurrentlySuspended = Boolean(policy?.is_suspended);
      const updated = await toggleSuspension(
        clubId,
        !isCurrentlySuspended,
        !isCurrentlySuspended ? "Emergency owner intervention: all staff authorities frozen." : undefined
      );
      setPolicy(updated);
      if (isCurrentlySuspended) {
        toast.success("Club delegation restored. Appointed staff powers re-activated.");
      } else {
        toast.warning("EMERGENCY: All staff delegation frozen. Direct owner approval required for all actions.");
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || "Failed to toggle suspension");
    } finally {
      setSuspending(false);
    }
  };

  const handleSaveThresholds = async () => {
    if (!thresholds) return;
    setSavingThresholds(true);
    try {
      const updated = await updateFinancialThresholds(clubId, thresholds);
      setPolicy(updated);
      toast.success("Financial approval limits updated successfully.");
    } catch (err: any) {
      toast.error(err?.response?.data?.detail || "Failed to save financial limits");
    } finally {
      setSavingThresholds(false);
    }
  };

  const handleDecisionResolved = (decisionId: string) => {
    setEscalations((prev) => prev.filter((e) => e.id !== decisionId));
    fetchDecisions(clubId, 40).then((res) => setDecisions(res.decisions));
  };

  return (
    <div className="space-y-6" data-testid="club-authority-panel">
      {/* 1. Header Banner & Emergency Controls */}
      <div className="rounded-[10px] border border-[#2E4A73] bg-[#0F1C30] p-6 sm:p-8">
        <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
          <div className="space-y-2">
            <h1 className="gx-display text-3xl font-black uppercase tracking-tight text-[#F2F5FA] sm:text-4xl">
              Club Authority & Governance
            </h1>
            <p className="max-w-2xl text-xs leading-relaxed text-[#9BAAC2] sm:text-sm">
              Define operational responsibility, financial thresholds, and approval chains. Empower appointed sporting
              and operational executives while retaining absolute sovereign veto rights.
            </p>
          </div>

          {/* Emergency Suspension Toggle */}
          <div className="flex shrink-0 flex-col items-stretch gap-3 sm:flex-row sm:items-center">
            <button
              type="button"
              disabled={suspending || loading}
              onClick={handleToggleSuspension}
              className={`gx-btn px-5 py-3 text-xs font-black uppercase tracking-wider ${
                policy?.is_suspended
                  ? "bg-[#22C58B] text-[#08111E] hover:bg-[#22C58B]/90"
                  : "border border-[#E5534B]/60 bg-[#E5534B]/15 text-[#FCA5A5] hover:bg-[#E5534B]/25 hover:text-white"
              }`}
              data-testid="btn-toggle-suspension"
            >
              <AlertOctagon className="h-4 w-4" />
              <span>{policy?.is_suspended ? "Restore Delegation" : "Emergency Freeze"}</span>
            </button>
          </div>
        </div>

        {/* Emergency Suspension Alert Banner */}
        {policy?.is_suspended && (
          <div className="mt-6 flex items-center space-x-3 rounded-[10px] border border-[#E5534B]/60 bg-[#E5534B]/10 p-4 text-[#FCA5A5]">
            <AlertOctagon className="h-6 w-6 shrink-0 text-[#E5534B]" />
            <div className="text-xs">
              <span className="block font-bold uppercase tracking-wider text-[#F2F5FA]">
                Delegation Jurisdiction Suspended
              </span>
              <span>
                {policy.suspension_reason ||
                  "All staff authorities are currently frozen by owner decree. All operational actions require direct owner sign-off."}
              </span>
            </div>
          </div>
        )}
      </div>

      {/* 2. Management Mode Selector Strip */}
      <div className="space-y-4 rounded-[10px] border border-[#1E3250] bg-[#0F1C30] p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center space-x-2">
            <Sliders className="h-4 w-4 text-[#D4AF37]" />
            <h2 className="gx-display text-xl font-extrabold uppercase text-[#F2F5FA]">
              Club Delegation Mode
            </h2>
          </div>
          <span className="gx-mono rounded border border-[#D4AF37]/40 bg-[#D4AF37]/10 px-2.5 py-1 text-xs font-bold uppercase text-[#E8C766]">
            Active Mode: {policy?.mode.replace(/_/g, " ")}
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {MODES.map((m) => {
            const isSelected = policy?.mode === m.mode;
            return (
              <button
                key={m.mode}
                type="button"
                disabled={switchingMode || policy?.is_suspended}
                onClick={() => handleModeSwitch(m.mode)}
                className={`relative rounded-[10px] border p-4 text-left transition-colors ${
                  isSelected
                    ? "border-[#D4AF37] bg-[#162742]"
                    : "border-[#1E3250] bg-[#050B14] hover:border-[#2E4A73]"
                }`}
                data-testid={`mode-card-${m.mode}`}
              >
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-black uppercase tracking-wider text-[#F2F5FA]">
                    {m.label}
                  </span>
                  {isSelected && <span className="h-2.5 w-2.5 rounded-full bg-[#D4AF37]" />}
                </div>
                <span className="mb-2 inline-block rounded border border-[#1E3250] bg-[#0F1C30] px-2 py-0.5 text-[10px] font-bold text-[#D4AF37]">
                  {m.badge}
                </span>
                <p className="text-[11px] leading-relaxed text-[#9BAAC2]">{m.desc}</p>
              </button>
            );
          })}
        </div>
      </div>

      {/* 3. 3D Executive Boardroom Presentation Suite */}
      <div className="space-y-4 rounded-[10px] border border-[#2E4A73] bg-[#0F1C30] p-6">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div className="flex items-center space-x-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-[10px] border border-[#D4AF37]/40 bg-[#D4AF37]/10">
              <Building className="h-5 w-5 text-[#D4AF37]" />
            </div>
            <div>
              <h3 className="gx-display text-xl font-extrabold uppercase text-[#F2F5FA]">
                Executive Boardroom 3D Suite
              </h3>
              <span className="gx-mono text-[11px] text-[#9BAAC2]">Scene: {boardroomScene}</span>
            </div>
          </div>

          <div className="flex items-center space-x-2">
            <button
              type="button"
              onClick={() =>
                setBoardroomScene(
                  boardroomScene === "boardroom_meeting" ? "boardroom_clash" : "boardroom_meeting"
                )
              }
              className="gx-btn gx-btn-secondary px-3 py-1.5 text-xs"
              data-testid="btn-toggle-boardroom-lighting"
            >
              Toggle Ambiance ({boardroomScene === "boardroom_meeting" ? "Day Meeting" : "Night Clash"})
            </button>
            <button
              type="button"
              onClick={() => setShow3DSuite(!show3DSuite)}
              className="gx-btn gx-btn-ghost px-3 py-1.5 text-xs"
            >
              {show3DSuite ? "Collapse 3D" : "Expand 3D"}
            </button>
          </div>
        </div>

        {show3DSuite && (
          <div className="relative h-[280px] overflow-hidden rounded-[10px] border border-[#1E3250] bg-[#050B14] sm:h-[340px]">
            <GtexSceneViewport
              sceneId={boardroomScene}
              autoRotate={true}
              qualityPreset="high"
              showControls={true}
              customTitle="Executive Boardroom & High-Stakes Negotiation Suite"
            />
          </div>
        )}
      </div>

      {/* 4. Financial Thresholds Configuration */}
      {thresholds && (
        <div className="space-y-4 rounded-[10px] border border-[#1E3250] bg-[#0F1C30] p-6">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div>
              <h3 className="gx-display flex items-center space-x-2 text-xl font-extrabold uppercase text-[#F2F5FA]">
                <DollarSign className="h-4 w-4 text-[#22C58B]" />
                <span>Financial Authority Thresholds (GTX)</span>
              </h3>
              <p className="mt-0.5 text-xs text-[#9BAAC2]">
                Staff proposals exceeding these financial ceilings automatically escalate to the Chairman for approval.
              </p>
            </div>
            <button
              type="button"
              disabled={savingThresholds || policy?.is_suspended}
              onClick={handleSaveThresholds}
              className="gx-btn gx-btn-primary self-start sm:self-auto"
              data-testid="btn-save-thresholds"
            >
              <CheckCircle className="h-3.5 w-3.5" />
              <span>Save Approval Limits</span>
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div className="space-y-1 rounded-[10px] border border-[#1E3250] bg-[#050B14] p-3.5">
              <label className="gx-label">Player Recruitment Ceiling</label>
              <div className="flex items-center space-x-2">
                <input
                  type="number"
                  min="0"
                  step="1000"
                  disabled={policy?.is_suspended}
                  value={thresholds.recruitment_max_gtex}
                  onChange={(e) =>
                    setThresholds({ ...thresholds, recruitment_max_gtex: Number(e.target.value) })
                  }
                  className="gx-input gx-mono w-full font-bold tabular-nums text-[#22C58B]"
                  data-testid="input-recruitment-threshold"
                />
                <span className="gx-mono text-xs text-[#9BAAC2]">GTX</span>
              </div>
            </div>

            <div className="space-y-1 rounded-[10px] border border-[#1E3250] bg-[#050B14] p-3.5">
              <label className="gx-label">Minimum Player Sale Floor</label>
              <div className="flex items-center space-x-2">
                <input
                  type="number"
                  min="0"
                  step="1000"
                  disabled={policy?.is_suspended}
                  value={thresholds.sales_min_gtex}
                  onChange={(e) =>
                    setThresholds({ ...thresholds, sales_min_gtex: Number(e.target.value) })
                  }
                  className="gx-input gx-mono w-full font-bold tabular-nums text-[#22C58B]"
                  data-testid="input-sales-threshold"
                />
                <span className="gx-mono text-xs text-[#9BAAC2]">GTX</span>
              </div>
            </div>

            <div className="space-y-1 rounded-[10px] border border-[#1E3250] bg-[#050B14] p-3.5">
              <label className="gx-label">Season Sales Target</label>
              <div className="flex items-center space-x-2">
                <input
                  type="number"
                  min="0"
                  step="1000"
                  disabled={policy?.is_suspended}
                  value={thresholds.sales_target_gtex || 0}
                  onChange={(e) =>
                    setThresholds({ ...thresholds, sales_target_gtex: Number(e.target.value) })
                  }
                  className="gx-input gx-mono w-full font-bold tabular-nums text-[#22C58B]"
                  data-testid="input-sales-target"
                />
                <span className="gx-mono text-xs text-[#9BAAC2]">GTX</span>
              </div>
            </div>

            <div className="space-y-1 rounded-[10px] border border-[#1E3250] bg-[#050B14] p-3.5">
              <label className="gx-label">Operational Spend Ceiling</label>
              <div className="flex items-center space-x-2">
                <input
                  type="number"
                  min="0"
                  step="500"
                  disabled={policy?.is_suspended}
                  value={thresholds.operational_spend_max_gtex}
                  onChange={(e) =>
                    setThresholds({
                      ...thresholds,
                      operational_spend_max_gtex: Number(e.target.value),
                    })
                  }
                  className="gx-input gx-mono w-full font-bold tabular-nums text-[#22C58B]"
                  data-testid="input-operational-threshold"
                />
                <span className="gx-mono text-xs text-[#9BAAC2]">GTX</span>
              </div>
            </div>

            <div className="space-y-1 rounded-[10px] border border-[#1E3250] bg-[#050B14] p-3.5">
              <label className="gx-label">Contract Renewal Max Wage</label>
              <div className="flex items-center space-x-2">
                <input
                  type="number"
                  min="0"
                  step="500"
                  disabled={policy?.is_suspended}
                  value={thresholds.contract_renewal_max_weekly_wage_gtex}
                  onChange={(e) =>
                    setThresholds({
                      ...thresholds,
                      contract_renewal_max_weekly_wage_gtex: Number(e.target.value),
                    })
                  }
                  className="gx-input gx-mono w-full font-bold tabular-nums text-[#E8C766]"
                  data-testid="input-contract-threshold"
                />
                <span className="gx-mono text-xs text-[#E8C766]">FAN/wk</span>
              </div>
            </div>

            <div className="space-y-1 rounded-[10px] border border-[#1E3250] bg-[#050B14] p-3.5">
              <label className="gx-label">Campus Facility Spend Ceiling</label>
              <div className="flex items-center space-x-2">
                <input
                  type="number"
                  min="0"
                  step="1000"
                  disabled={policy?.is_suspended}
                  value={thresholds.facility_spend_max_gtex}
                  onChange={(e) =>
                    setThresholds({
                      ...thresholds,
                      facility_spend_max_gtex: Number(e.target.value),
                    })
                  }
                  className="gx-input gx-mono w-full font-bold tabular-nums text-[#22C58B]"
                  data-testid="input-facility-threshold"
                />
                <span className="gx-mono text-xs text-[#9BAAC2]">GTX</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 5. Main Functional Views Navigation */}
      <div className="space-y-6">
        <div className="flex flex-wrap items-center gap-2 rounded-[10px] border border-[#1E3250] bg-[#050B14] p-1.5">
          <button
            type="button"
            onClick={() => setActiveTab("org")}
            className={`gx-btn ${activeTab === "org" ? "gx-btn-primary" : "gx-btn-ghost"}`}
            data-testid="tab-org-hierarchy"
          >
            <Users className="h-4 w-4" />
            <span>Organizational Hierarchy</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("matrix")}
            className={`gx-btn ${activeTab === "matrix" ? "gx-btn-primary" : "gx-btn-ghost"}`}
            data-testid="tab-activity-matrix"
          >
            <Sliders className="h-4 w-4" />
            <span>Activity Delegation Matrix</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("escalations")}
            className={`gx-btn relative ${activeTab === "escalations" ? "gx-btn-primary" : "gx-btn-ghost"}`}
            data-testid="tab-pending-escalations"
          >
            <FileCheck className="h-4 w-4" />
            <span>Pending Escalations</span>
            {escalations.length > 0 && (
              <span className="ml-1.5 rounded-full bg-[#F0523A] px-2 py-0.5 text-[10px] font-black text-[#F2F5FA]">
                {escalations.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("audit")}
            className={`gx-btn ${activeTab === "audit" ? "gx-btn-primary" : "gx-btn-ghost"}`}
            data-testid="tab-decision-audit"
          >
            <History className="h-4 w-4" />
            <span>Decision Audit Log</span>
          </button>
        </div>

        {/* Tab Body */}
        <div>
          {activeTab === "org" && (
            <OrganizationalStructureView orgStructure={orgStructure} isLoading={loading} />
          )}

          {activeTab === "matrix" && (
            <DelegationActivityMatrix
              clubId={clubId}
              policy={policy}
              onPolicyUpdated={(up) => {
                setPolicy(up);
                setThresholds(up.financial_thresholds);
              }}
            />
          )}

          {activeTab === "escalations" && (
            <PendingEscalationsCard
              clubId={clubId}
              escalations={escalations}
              onDecisionResolved={handleDecisionResolved}
            />
          )}

          {activeTab === "audit" && (
            <DecisionAuditHistory decisions={decisions} isLoading={loading} />
          )}
        </div>
      </div>
    </div>
  );
};
