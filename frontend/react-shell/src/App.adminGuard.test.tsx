import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";

let mockAuthState: {
  user: Record<string, unknown> | null;
  loading: boolean;
} = {
  user: null,
  loading: false,
};

jest.mock("react-router-dom", () => {
  const ReactModule = require("react");
  return {
    BrowserRouter: ({ children }: any) => ReactModule.createElement(ReactModule.Fragment, null, children),
    Routes: ({ children }: any) => ReactModule.createElement(ReactModule.Fragment, null, children),
    Route: () => null,
    Navigate: ({ to, replace }: { to: string; replace?: boolean }) =>
      ReactModule.createElement(
        "div",
        { "data-testid": "navigate-to", "data-replace": String(Boolean(replace)) },
        to,
      ),
    useLocation: () => ({ pathname: "/admin/advertising", search: "", hash: "" }),
    useParams: () => ({}),
    useNavigate: () => jest.fn(),
    Link: ({ to, children }: any) => ReactModule.createElement("a", { href: to }, children),
    NavLink: ({ to, children }: any) => ReactModule.createElement("a", { href: to }, children),
    Outlet: () => null,
  };
});

jest.mock("sonner", () => ({ Toaster: () => null }));
jest.mock("@/lib/auth", () => ({
  AuthProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useAuth: () => mockAuthState,
}));
jest.mock("@/lib/skin-engine", () => ({
  SkinProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
jest.mock("@/lib/audio", () => ({
  GtexAudioProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
jest.mock("@/lib/publicPath", () => ({ ROUTER_BASENAME: "" }));
jest.mock("@/components/gtex/AppShell", () => () => null);
jest.mock("@/components/advertising/GtexAdvertising", () => ({
  GtexAdvertisingProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
jest.mock("@/components/analytics/PublicTrafficTracker", () => ({
  PublicTrafficTracker: () => null,
}));
jest.mock("@/components/gtex/ui", () => ({
  Loading: ({ label }: { label?: string }) => (
    <div data-testid="loading-state">{label || "Loading..."}</div>
  ),
}));

// Stub eager page imports in App.tsx so Jest does not compile the entire app tree
jest.mock("@/pages/Landing", () => () => null);
jest.mock("@/pages/NigeriaPlay", () => () => null);
jest.mock("@/pages/AuthPage", () => () => null);
jest.mock("@/pages/Onboarding", () => () => null);
jest.mock("@/pages/ControlCenter", () => () => null);
jest.mock("@/pages/MyClubs", () => () => null);
jest.mock("@/pages/Market", () => () => null);
jest.mock("@/pages/TransferHub", () => () => null);
jest.mock("@/pages/RegenWorld", () => () => null);
jest.mock("@/pages/RegenAwards", () => () => null);
jest.mock("@/pages/Competitions", () => () => null);
jest.mock("@/pages/CompetitionDetail", () => () => null);
jest.mock("@/pages/Squad", () => () => null);
jest.mock("@/pages/StaffMarket", () => () => null);
jest.mock("@/pages/Lineup", () => () => null);
jest.mock("@/pages/Academy", () => () => null);
jest.mock("@/pages/CreatorAccess", () => () => null);
jest.mock("@/pages/CoinTraders", () => () => null);
jest.mock("@/pages/Finance", () => () => null);
jest.mock("@/pages/Referrals", () => () => null);
jest.mock("@/pages/Inbox", () => () => null);
jest.mock("@/pages/Community", () => () => null);
jest.mock("@/pages/AdvertiserAuthPage", () => () => null);
jest.mock("@/pages/PaymentCallback", () => () => null);
jest.mock("@/pages/NationalTeam", () => () => null);
jest.mock("@/pages/ClubStory", () => ({ ClubStory: () => null }));
jest.mock("@/pages/PublicClubProfile", () => () => null);
jest.mock("@/pages/Newsroom", () => ({ Newsroom: () => null }));
jest.mock("@/pages/Jackpot", () => () => null);
jest.mock("@/pages/AppearanceStudio", () => () => null);
jest.mock("@/pages/ClubAuthorityPage", () => ({ ClubAuthorityPage: () => null }));

import { AdminRouteGuard } from "./App";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

function renderGuard(container: HTMLElement): Root {
  const root = createRoot(container);
  act(() => {
    root.render(
      <AdminRouteGuard>
        <div data-testid="admin-advertising-page">Admin Advertising Console</div>
      </AdminRouteGuard>,
    );
  });
  return root;
}

describe("AdminRouteGuard", () => {
  let container: HTMLDivElement;
  let root: Root | null = null;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    mockAuthState = { user: null, loading: false };
  });

  afterEach(() => {
    if (root) {
      act(() => {
        root?.unmount();
      });
      root = null;
    }
    container.remove();
  });

  test("renders loading state while verifying admin access", () => {
    mockAuthState = { user: null, loading: true };
    root = renderGuard(container);

    expect(container.querySelector('[data-testid="loading-state"]')?.textContent).toBe(
      "Verifying GTEX Admin Access...",
    );
    expect(container.querySelector('[data-testid="admin-advertising-page"]')).toBeNull();
  });

  test("redirects unauthenticated users hitting /admin/advertising to /login", () => {
    mockAuthState = { user: null, loading: false };
    root = renderGuard(container);

    const nav = container.querySelector('[data-testid="navigate-to"]');
    expect(nav?.textContent).toBe("/login");
    expect(nav?.getAttribute("data-replace")).toBe("true");
    expect(container.querySelector('[data-testid="admin-advertising-page"]')).toBeNull();
  });

  test.each(["club_owner", "user", "advertiser"])(
    "redirects non-admin role (%s) hitting /admin/advertising to /app",
    (role) => {
      mockAuthState = {
        user: { id: "u-1", role },
        loading: false,
      };
      root = renderGuard(container);

      const nav = container.querySelector('[data-testid="navigate-to"]');
      expect(nav?.textContent).toBe("/app");
      expect(nav?.getAttribute("data-replace")).toBe("true");
      expect(container.querySelector('[data-testid="admin-advertising-page"]')).toBeNull();
    },
  );

  test.each(["admin", "super_admin", "ADMIN", "SUPER_ADMIN"])(
    "allows %s role through to /admin/advertising",
    (role) => {
      mockAuthState = {
        user: { id: "admin-1", role },
        loading: false,
      };
      root = renderGuard(container);

      expect(container.querySelector('[data-testid="navigate-to"]')).toBeNull();
      expect(container.querySelector('[data-testid="admin-advertising-page"]')?.textContent).toBe(
        "Admin Advertising Console",
      );
    },
  );
});
