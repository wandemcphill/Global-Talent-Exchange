import React from "react";
import { useParams, Link } from "react-router-dom";
import { useActiveClub } from "@/lib/owner";
import { ClubAuthorityPanel } from "@/components/governance/ClubAuthorityPanel";
import { Shield, ArrowLeft, Building2 } from "lucide-react";

export const ClubAuthorityPage: React.FC = () => {
  const { clubId: routeClubId } = useParams<{ clubId?: string }>();
  const { active, clubs } = useActiveClub();

  const clubId = routeClubId || active?.club_id;
  const clubName = active?.club_name || "Your Club";

  if (!clubId) {
    return (
      <div className="mx-auto max-w-7xl space-y-6 p-8">
        <div className="space-y-4 rounded-[10px] border border-[#1E3250] bg-[#0F1C30] p-8 text-center">
          <Shield className="mx-auto h-12 w-12 text-[#D4AF37]" />
          <h2 className="gx-display text-2xl font-extrabold uppercase text-[#F2F5FA]">No Club Found</h2>
          <p className="mx-auto max-w-md text-sm text-[#9BAAC2]">
            Claim or select a club to configure ownership governance and executive delegation policies.
          </p>
          <Link
            to="/app/clubs"
            className="gx-btn gx-btn-primary inline-flex items-center space-x-2"
          >
            <span>View My Clubs</span>
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6 lg:p-8" data-testid="club-authority-page">
      {/* Breadcrumb / Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1E3250] pb-3">
        <div className="flex items-center space-x-3 text-xs text-[#9BAAC2]">
          <Link to="/app" className="flex items-center space-x-1 transition hover:text-[#F2F5FA]">
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Control Center</span>
          </Link>
          <span className="text-[#6B7E9B]">/</span>
          <span className="font-semibold text-[#D4AF37]">{clubName}</span>
          <span className="text-[#6B7E9B]">/</span>
          <span className="font-bold text-[#F2F5FA]">Authority & Governance</span>
        </div>

        {clubs && clubs.length > 1 && (
          <div className="flex items-center space-x-2 text-xs">
            <Building2 className="h-3.5 w-3.5 text-[#D4AF37]" />
            <span className="text-[#9BAAC2]">Active Club:</span>
            <span className="font-bold text-[#F2F5FA]">{clubName}</span>
          </div>
        )}
      </div>

      {/* Main Authority Component */}
      <ClubAuthorityPanel clubId={clubId} />
    </div>
  );
};

export default ClubAuthorityPage;
