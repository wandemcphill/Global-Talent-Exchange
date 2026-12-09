import React from "react";
import { BrowserRouter, Navigate, Route, Routes, useLocation, useParams } from "react-router-dom";
import { Toaster } from "sonner";
import { AuthProvider, useAuth } from "@/lib/auth";
import AppShell from "@/components/gtex/AppShell";
import Landing from "@/pages/Landing";
import NigeriaPlay from "@/pages/NigeriaPlay";
import AuthPage from "@/pages/AuthPage";
import Onboarding from "@/pages/Onboarding";
import ControlCenter from "@/pages/ControlCenter";
import MyClubs from "@/pages/MyClubs";
import Market from "@/pages/Market";
import TransferHub from "@/pages/TransferHub";
import RegenWorld from "@/pages/RegenWorld";
import RegenAwards from "@/pages/RegenAwards";
import Competitions from "@/pages/Competitions";
import CompetitionDetail from "@/pages/CompetitionDetail";
const MatchCenter = React.lazy(() => import("@/pages/MatchCenter"));
const VisualReviewPage = React.lazy(() => import("@/pages/VisualReviewPage"));
const GiftCapturePage = React.lazy(() => import("@/pages/GiftCapturePage"));
import Squad from "@/pages/Squad";
import StaffMarket from "@/pages/StaffMarket";
import Lineup from "@/pages/Lineup";
import Academy from "@/pages/Academy";
import CreatorAccess from "@/pages/CreatorAccess";
import CoinTraders from "@/pages/CoinTraders";
import Finance from "@/pages/Finance";
import Referrals from "@/pages/Referrals";
import InboxPage from "@/pages/Inbox";
import CommunityPage from "@/pages/Community";
const Admin = React.lazy(() => import("@/pages/Admin"));
const ReferralAdmin = React.lazy(() => import("@/pages/ReferralAdmin"));
const AdminAdvertising = React.lazy(() => import("@/pages/AdminAdvertising"));
const CommercialPublicPortal = React.lazy(() => import("@/pages/CommercialPublicPortal"));
import AdvertiserAuthPage from "@/pages/AdvertiserAuthPage";
const AdvertiserWorkspacePortal = React.lazy(() => import("@/pages/AdvertiserWorkspacePortal"));
import PaymentCallback from "@/pages/PaymentCallback";
import NationalTeam from "@/pages/NationalTeam";
import { ClubStory } from "@/pages/ClubStory";
import PublicClubProfile from "@/pages/PublicClubProfile";
import { Newsroom } from "@/pages/Newsroom";
const Showroom = React.lazy(() =>
  import("@/pages/Showroom").then((m) => ({ default: m.Showroom })),
);
const ClubCampus = React.lazy(() => import("@/pages/ClubCampus"));
import Jackpot from "@/pages/Jackpot";
import AppearanceStudio from "@/pages/AppearanceStudio";
const ClubIdentityStudio = React.lazy(() => import("@/pages/ClubIdentityStudio"));
import { ClubAuthorityPage } from "@/pages/ClubAuthorityPage";
import { SkinProvider } from "@/lib/skin-engine";
import { ROUTER_BASENAME } from "@/lib/publicPath";
import { GtexAdvertisingProvider } from "@/components/advertising/GtexAdvertising";
import { GtexAudioProvider } from "@/lib/audio";
import { Loading } from "@/components/gtex/ui";
import { PublicTrafficTracker } from "@/components/analytics/PublicTrafficTracker";

function AdvertiserRouteGuard({ children }: { children: React.ReactElement }) {
  const { user, loading } = useAuth();
  if (loading) return <Loading label="Opening GTEX Commercial Network..." />;
  if (!user) return <Navigate to="/advertiser/login" replace />;
  const role = String(user.role || "").toLowerCase();
  const accountType = String(user.account_type || user.accountType || "").toLowerCase();
  const isAllowed =
    role === "advertiser" ||
    accountType === "advertiser" ||
    role === "admin" ||
    role === "super_admin";
  if (!isAllowed) {
    return <Navigate to="/advertise" replace />;
  }
  return children;
}

export function AdminRouteGuard({ children }: { children: React.ReactElement }) {
  const { user, loading } = useAuth();
  if (loading) return <Loading label="Verifying GTEX Admin Access..." />;
  if (!user) return <Navigate to="/login" replace />;
  const role = String(user.role || "").toLowerCase();
  if (role !== "admin" && role !== "super_admin") {
    return <Navigate to="/app" replace />;
  }
  return children;
}

function LegacyAdvertisingRedirect() {
  const { user } = useAuth();
  const role = String(user?.role || "").toLowerCase();
  const accountType = String(user?.account_type || user?.accountType || "").toLowerCase();
  if (role === "advertiser" || accountType === "advertiser") {
    return <Navigate to="/advertiser/dashboard" replace />;
  }
  return <Navigate to="/advertise" replace />;
}

function MatchRedirect() {
  const { id } = useParams();
  const { search } = useLocation();
  return <Navigate to={`/app/match/${encodeURIComponent(id || "")}${search || ""}`} replace />;
}

function CompetitionRedirect() {
  const { id } = useParams();
  const { search } = useLocation();
  return (
    <Navigate to={`/app/competitions/${encodeURIComponent(id || "")}${search || ""}`} replace />
  );
}

export default function App() {
  return (
    <AuthProvider>
      <SkinProvider>
        <GtexAudioProvider>
          <BrowserRouter basename={ROUTER_BASENAME}>
            <PublicTrafficTracker />
            <React.Suspense fallback={<Loading label="Loading GTEX 3D Studio..." />}>
              <Routes>
                {/* Public GTEX Consumer Routes */}
                <Route path="/visual-review" element={<VisualReviewPage />} />
                <Route path="/gift-capture" element={<GiftCapturePage />} />
                <Route
                  path="/"
                  element={
                    <GtexAdvertisingProvider>
                      <Landing />
                    </GtexAdvertisingProvider>
                  }
                />
                <Route path="/nigeria" element={<NigeriaPlay />} />
                <Route path="/play-in-nigeria" element={<Navigate to="/nigeria" replace />} />
                <Route
                  path="/login"
                  element={
                    <GtexAdvertisingProvider>
                      <AuthPage mode="login" />
                    </GtexAdvertisingProvider>
                  }
                />
                <Route
                  path="/signup"
                  element={
                    <GtexAdvertisingProvider>
                      <AuthPage mode="signup" />
                    </GtexAdvertisingProvider>
                  }
                />
                <Route path="/onboarding" element={<Onboarding />} />
                <Route path="/payment/callback" element={<PaymentCallback />} />
                <Route path="/club/:clubSlug" element={<PublicClubProfile />} />
                <Route path="/clubs/:clubSlug" element={<PublicClubProfile />} />
                <Route path="/inbox" element={<Navigate to="/app/inbox" replace />} />
                <Route path="/notifications" element={<Navigate to="/app/inbox" replace />} />
                <Route path="/news" element={<Navigate to="/app/newsroom" replace />} />
                <Route path="/broadcast/live" element={<Navigate to="/app/competitions" replace />} />
                <Route path="/world/regens" element={<Navigate to="/app/regen-world" replace />} />
                <Route path="/national-team" element={<Navigate to="/app/national" replace />} />
                <Route path="/player-cards" element={<Navigate to="/app/market" replace />} />
                <Route path="/gtex/jackpot" element={<Navigate to="/app/jackpot" replace />} />
                <Route path="/gtex/jackpot/win" element={<Navigate to="/app/jackpot" replace />} />
                <Route path="/competitions/:id" element={<CompetitionRedirect />} />
                <Route path="/match/:id" element={<MatchRedirect />} />
                <Route path="/matches/:id" element={<MatchRedirect />} />

                {/* Dedicated GTEX Commercial Network Public Portal */}
                <Route path="/advertise" element={<CommercialPublicPortal />} />
                <Route
                  path="/advertise/music"
                  element={<CommercialPublicPortal division="music" initialTab="music" />}
                />
                <Route
                  path="/advertise/brands"
                  element={<CommercialPublicPortal division="brands" initialTab="brands" />}
                />
                <Route
                  path="/advertise/pricing"
                  element={<CommercialPublicPortal initialTab="pricing" />}
                />
                <Route
                  path="/advertise/login"
                  element={<Navigate to="/advertiser/login" replace />}
                />
                <Route
                  path="/advertise/register"
                  element={<Navigate to="/advertiser/register" replace />}
                />

                {/* Dedicated Commercial Advertiser Authentication Routes */}
                <Route
                  path="/advertiser/login"
                  element={<AdvertiserAuthPage mode="login" initialMode="login" />}
                />
                <Route
                  path="/advertiser/register"
                  element={<AdvertiserAuthPage mode="register" initialMode="register" />}
                />

                {/* Dedicated Independent Advertiser Workspace Management Portal */}
                <Route
                  path="/advertiser"
                  element={<Navigate to="/advertiser/dashboard" replace />}
                />
                <Route
                  path="/advertiser/dashboard"
                  element={
                    <AdvertiserRouteGuard>
                      <AdvertiserWorkspacePortal section="dashboard" />
                    </AdvertiserRouteGuard>
                  }
                />
                <Route
                  path="/advertiser/campaigns"
                  element={
                    <AdvertiserRouteGuard>
                      <AdvertiserWorkspacePortal section="campaigns" />
                    </AdvertiserRouteGuard>
                  }
                />
                <Route
                  path="/advertiser/campaigns/new"
                  element={
                    <AdvertiserRouteGuard>
                      <AdvertiserWorkspacePortal section="new-campaign" />
                    </AdvertiserRouteGuard>
                  }
                />
                <Route
                  path="/advertiser/campaigns/:id"
                  element={
                    <AdvertiserRouteGuard>
                      <AdvertiserWorkspacePortal section="campaign-detail" />
                    </AdvertiserRouteGuard>
                  }
                />
                <Route
                  path="/advertiser/brands"
                  element={
                    <AdvertiserRouteGuard>
                      <AdvertiserWorkspacePortal section="brands" />
                    </AdvertiserRouteGuard>
                  }
                />
                <Route
                  path="/advertiser/music"
                  element={
                    <AdvertiserRouteGuard>
                      <AdvertiserWorkspacePortal section="music" />
                    </AdvertiserRouteGuard>
                  }
                />
                <Route
                  path="/advertiser/billing"
                  element={
                    <AdvertiserRouteGuard>
                      <AdvertiserWorkspacePortal section="billing" />
                    </AdvertiserRouteGuard>
                  }
                />
                <Route
                  path="/advertiser/subscriptions"
                  element={
                    <AdvertiserRouteGuard>
                      <AdvertiserWorkspacePortal section="subscriptions" />
                    </AdvertiserRouteGuard>
                  }
                />
                <Route
                  path="/advertiser/reports"
                  element={
                    <AdvertiserRouteGuard>
                      <AdvertiserWorkspacePortal section="reports" />
                    </AdvertiserRouteGuard>
                  }
                />
                <Route
                  path="/advertiser/settings"
                  element={
                    <AdvertiserRouteGuard>
                      <AdvertiserWorkspacePortal section="settings" />
                    </AdvertiserRouteGuard>
                  }
                />

                {/* Dedicated Top-Level Commercial Administration Routes */}
                <Route
                  path="/admin/advertising"
                  element={
                    <AdminRouteGuard>
                      <AdminAdvertising initialSection="campaigns" />
                    </AdminRouteGuard>
                  }
                />
                <Route
                  path="/admin/advertising/accounts"
                  element={
                    <AdminRouteGuard>
                      <AdminAdvertising initialSection="accounts" />
                    </AdminRouteGuard>
                  }
                />
                <Route
                  path="/admin/advertising/campaigns"
                  element={
                    <AdminRouteGuard>
                      <AdminAdvertising initialSection="campaigns" />
                    </AdminRouteGuard>
                  }
                />
                <Route
                  path="/admin/advertising/music"
                  element={
                    <AdminRouteGuard>
                      <AdminAdvertising initialSection="music" />
                    </AdminRouteGuard>
                  }
                />
                <Route
                  path="/admin/advertising/placements"
                  element={
                    <AdminRouteGuard>
                      <AdminAdvertising initialSection="placements" />
                    </AdminRouteGuard>
                  }
                />
                <Route
                  path="/admin/advertising/pricing"
                  element={
                    <AdminRouteGuard>
                      <AdminAdvertising initialSection="pricing" />
                    </AdminRouteGuard>
                  }
                />
                <Route
                  path="/admin/advertising/payments"
                  element={
                    <AdminRouteGuard>
                      <AdminAdvertising initialSection="payments" />
                    </AdminRouteGuard>
                  }
                />
                <Route
                  path="/admin/advertising/analytics"
                  element={
                    <AdminRouteGuard>
                      <AdminAdvertising initialSection="analytics" />
                    </AdminRouteGuard>
                  }
                />

                {/* Authenticated Normal GTEX Application Routes */}
                <Route path="/app" element={<AppShell />}>
                  <Route index element={<ControlCenter />} />
                  <Route path="clubs" element={<MyClubs />} />
                  <Route path="governance" element={<ClubAuthorityPage />} />
                  <Route path="clubs/:clubId/governance" element={<ClubAuthorityPage />} />
                  <Route path="authority" element={<ClubAuthorityPage />} />
                  <Route path="clubs/:clubId/authority" element={<ClubAuthorityPage />} />
                  <Route path="showroom" element={<Showroom />} />
                  <Route path="clubs/:clubId/showroom" element={<Showroom />} />
                  <Route path="campus" element={<ClubCampus />} />
                  <Route path="clubs/:clubId/campus" element={<ClubCampus />} />
                  <Route path="story" element={<ClubStory />} />
                  <Route path="clubs/:clubId/story" element={<ClubStory />} />
                  <Route path="newsroom" element={<Newsroom />} />
                  <Route path="market" element={<Market />} />
                  <Route path="transfer-hub" element={<TransferHub />} />
                  <Route path="regen-world" element={<RegenWorld />} />
                  <Route path="awards" element={<RegenAwards />} />
                  <Route path="competitions" element={<Competitions />} />
                  <Route path="competitions/:id" element={<CompetitionDetail />} />
                  <Route path="play" element={<Navigate to="/app/competitions" replace />} />
                  <Route path="match" element={<Navigate to="/app/competitions" replace />} />
                  <Route path="matches" element={<Navigate to="/app/competitions" replace />} />
                  <Route path="match/:id" element={<MatchCenter />} />
                  <Route path="matches/:id" element={<MatchCenter />} />
                  <Route path="squad" element={<Squad />} />
                  <Route path="staff" element={<Navigate to="/app/staff-market" replace />} />
                  <Route path="staff-market" element={<StaffMarket />} />
                  <Route path="lineup" element={<Lineup />} />
                  <Route path="academy" element={<Academy />} />
                  <Route path="build-a-son" element={<Academy />} />
                  <Route path="regens/create-son" element={<Academy />} />
                  <Route path="trophies" element={<ClubStory />} />
                  <Route path="dynasty" element={<ClubStory />} />
                  <Route path="club" element={<Navigate to="/app/clubs" replace />} />
                  <Route path="wallet" element={<Navigate to="/app/finance" replace />} />
                  <Route path="player-cards" element={<Navigate to="/app/market" replace />} />
                  <Route path="players" element={<Navigate to="/app/market" replace />} />
                  <Route path="transfers" element={<Navigate to="/app/transfer-hub" replace />} />
                  <Route
                    path="club-sale-market"
                    element={<Navigate to="/app/market?tab=club-sales" replace />}
                  />
                  <Route
                    path="clubs/sale-market"
                    element={<Navigate to="/app/market?tab=club-sales" replace />}
                  />
                  <Route path="national" element={<NationalTeam />} />
                  <Route path="finance" element={<Finance />} />
                  <Route path="referrals" element={<Referrals />} />
                  <Route path="jackpot" element={<Jackpot />} />
                  <Route path="creator-access" element={<CreatorAccess />} />
                  <Route path="advertising" element={<LegacyAdvertisingRedirect />} />
                  <Route path="coin-traders" element={<CoinTraders />} />
                  <Route path="inbox" element={<InboxPage />} />
                  <Route path="community" element={<CommunityPage />} />
                  <Route
                    path="admin"
                    element={
                      <AdminRouteGuard>
                        <Admin />
                      </AdminRouteGuard>
                    }
                  />
                  <Route
                    path="admin/referrals"
                    element={
                      <AdminRouteGuard>
                        <ReferralAdmin />
                      </AdminRouteGuard>
                    }
                  />
                  <Route
                    path="admin/advertising"
                    element={
                      <AdminRouteGuard>
                        <AdminAdvertising initialSection="campaigns" />
                      </AdminRouteGuard>
                    }
                  />
                  <Route
                    path="admin/advertising/accounts"
                    element={
                      <AdminRouteGuard>
                        <AdminAdvertising initialSection="accounts" />
                      </AdminRouteGuard>
                    }
                  />
                  <Route
                    path="admin/advertising/campaigns"
                    element={
                      <AdminRouteGuard>
                        <AdminAdvertising initialSection="campaigns" />
                      </AdminRouteGuard>
                    }
                  />
                  <Route
                    path="admin/advertising/music"
                    element={
                      <AdminRouteGuard>
                        <AdminAdvertising initialSection="music" />
                      </AdminRouteGuard>
                    }
                  />
                  <Route
                    path="admin/advertising/placements"
                    element={
                      <AdminRouteGuard>
                        <AdminAdvertising initialSection="placements" />
                      </AdminRouteGuard>
                    }
                  />
                  <Route
                    path="admin/advertising/pricing"
                    element={
                      <AdminRouteGuard>
                        <AdminAdvertising initialSection="pricing" />
                      </AdminRouteGuard>
                    }
                  />
                  <Route
                    path="admin/advertising/payments"
                    element={
                      <AdminRouteGuard>
                        <AdminAdvertising initialSection="payments" />
                      </AdminRouteGuard>
                    }
                  />
                  <Route
                    path="admin/advertising/analytics"
                    element={
                      <AdminRouteGuard>
                        <AdminAdvertising initialSection="analytics" />
                      </AdminRouteGuard>
                    }
                  />
                  <Route path="club/studio" element={<ClubIdentityStudio />} />
                  <Route path="clubs/:clubId/studio" element={<ClubIdentityStudio />} />
                  <Route path="settings/kit-studio" element={<ClubIdentityStudio />} />
                  <Route path="settings/appearance" element={<AppearanceStudio />} />
                  <Route
                    path="appearance"
                    element={<Navigate to="/app/settings/appearance" replace />}
                  />
                </Route>
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </React.Suspense>
          </BrowserRouter>
          <Toaster theme="dark" position="top-right" richColors />
        </GtexAudioProvider>
      </SkinProvider>
    </AuthProvider>
  );
}
