declare const describe: any;
declare const test: any;
declare const expect: any;
declare const beforeEach: any;
declare const afterEach: any;
declare const jest: any;

import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ControlCenter } from "./ControlCenter";

var mockApiGet = jest.fn();
var mockApiPost = jest.fn();
var mockNavigate = jest.fn();
var mockToastSuccess = jest.fn();
var mockToastError = jest.fn();

jest.mock("react-router-dom", () => {
  const ReactModule = require("react");
  return {
    useNavigate: () => mockNavigate,
    Link: ({ to, children, ...props }: any) =>
      ReactModule.createElement("a", { href: typeof to === "string" ? to : "#", ...props }, children),
  };
});

jest.mock("@/lib/auth", () => ({
  useAuth: () => ({
    user: { id: "owner-user-1", account_type: "user", display_name: "Test Owner" },
    loading: false,
  }),
}));

jest.mock("sonner", () => ({
  toast: {
    success: (...args: any[]) => mockToastSuccess(...args),
    error: (...args: any[]) => mockToastError(...args),
  },
}));

jest.mock("@/components/gtex/InventoryAdvert", () => ({
  LegendInventoryReel: () => {
    const ReactModule = require("react");
    return ReactModule.createElement("div", { "data-testid": "mock-legend-reel" });
  },
}));

jest.mock("@/components/gtex/ClubOperationsCentre3D", () => ({
  ClubOperationsCentre3D: ({ selectedDestinationKey }: any) => {
    const ReactModule = require("react");
    return ReactModule.createElement(
      "div",
      { "data-testid": "mock-ops-3d", "data-destination": selectedDestinationKey },
      `Ops: ${selectedDestinationKey}`,
    );
  },
}));

jest.mock("@/components/gtex/WorldClockCard", () => ({
  WorldClockCard: () => {
    const ReactModule = require("react");
    return ReactModule.createElement("div", { "data-testid": "mock-world-clock" }, "World Clock");
  },
}));

jest.mock("@/components/gtex/OwnerBriefingPanel", () => ({
  OwnerBriefingPanel: ({ onSelectDestination }: any) => {
    const ReactModule = require("react");
    return ReactModule.createElement(
      "button",
      {
        type: "button",
        "data-testid": "mock-briefing-select-dest",
        onClick: () => onSelectDestination("boardroom"),
      },
      "Open Boardroom",
    );
  },
}));

jest.mock("@/components/gtex/StaticPresentation", () => ({
  VogueStaffStill: ({ scene }: any) => {
    const ReactModule = require("react");
    return ReactModule.createElement("div", { "data-testid": "mock-vogue-still" }, scene);
  },
}));

jest.mock("@/components/gtex/ApexWidgets", () => ({
  HolographicPlayerCard: () => {
    const ReactModule = require("react");
    return ReactModule.createElement("div", { "data-testid": "mock-holo-card" });
  },
  TacticalPitch25D: () => {
    const ReactModule = require("react");
    return ReactModule.createElement("div", { "data-testid": "mock-pitch-25d" });
  },
  TelemetrySparklineCard: () => {
    const ReactModule = require("react");
    return ReactModule.createElement("div", { "data-testid": "mock-sparkline" });
  },
  placeFirstTeamOnPitch: () => [],
}));

jest.mock("@/lib/api", () => ({
  API: "http://localhost:8000/api",
  api: {
    get: (...args: any[]) => mockApiGet(...args),
    post: (...args: any[]) => mockApiPost(...args),
  },
  errMsg: (e: any) => String(e?.response?.data?.detail || e?.message || e || "Error"),
}));

async function flushPromises() {
  for (let i = 0; i < 6; i += 1) {
    await act(async () => {
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
  }
}

function setNativeValue(element: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto =
    element instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(proto, "value");
  descriptor?.set?.call(element, value);
  element.dispatchEvent(new Event("input", { bubbles: true }));
  element.dispatchEvent(new Event("change", { bubbles: true }));
}

describe("ControlCenter Executive Ownership Workspace", () => {
  let container: HTMLDivElement;
  let root: Root;
  let queryClient: QueryClient;

  beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    localStorage.clear();
    mockApiGet.mockReset();
    mockApiPost.mockReset();
    mockNavigate.mockReset();
    mockToastSuccess.mockReset();
    mockToastError.mockReset();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false, gcTime: 0 },
      },
    });

    mockApiGet.mockImplementation(async (url: string) => {
      if (url === "/owner/control-center") {
        return {
          data: {
            clubs: [
              {
                club_id: "club-exec-1",
                club_name: "Lagos Sovereign FC",
                short_name: "LSFC",
                stage: "active",
                division_name: "Premier Division",
                prestige: 84,
                value: 150000,
                value_trend: "4.2",
              },
            ],
            economy: {
              wallet: { gtex_total: 25000, gtex_earned: 8000, fan_total: 4200 },
            },
            ecosystem_waterfall: {
              club_tv_revenue_gtex: 6500,
              club_competition_grants_gtex: 3000,
              club_prize_winnings_gtex: 12000,
              club_matchday_revenue_gtex: 2400,
            },
            fixtures: { upcoming: [], recent: [] },
            inbox: [],
          },
        };
      }
      if (url === "/owner/clubs/club-exec-1") {
        return {
          data: {
            economy: { cash_gtex: 48000, gifts_fan_coin: 1500 },
            staff: {
              first_team_manager: { name: "Carlo Mensah", mood: 82, personal_agenda: "Title push" },
              general_manager: { name: "Nadia Okafor", mood: 78, personal_agenda: "Wage control" },
              head_of_youth_development: { name: "Ibrahim Musa", mood: 75, personal_agenda: "U21 pipeline" },
            },
            squad: [],
          },
        };
      }
      if (url === "/owner/finance") {
        return { data: { wallet: { gtex_total: 25000, fan_total: 4200 } } };
      }
      if (url === "/owner/world/clubs") {
        return {
          data: {
            clubs: [
              {
                club_id: "rival-9",
                club_name: "Accra Royals FC",
                short_name: "ARFC",
                country: "Ghana",
                division_name: "Premier Division",
                prestige: 79,
                squad_count: 23,
                trophies: 2,
              },
            ],
          },
        };
      }
      if (url === "/referrals/me/affiliate") {
        return { data: { code: "GTEX-EXEC-99" } };
      }
      return { data: {} };
    });

    mockApiPost.mockImplementation(async (url: string) => {
      if (url === "/clubs/club-exec-1/challenges") {
        return { data: { challenge: { id: "chal-77" } } };
      }
      return { data: { ok: true } };
    });
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    queryClient.clear();
    container.remove();
  });

  test("renders executive identity, financial strip, capital injection, press conference, win bonus, briefing sync, and world challenge", async () => {
    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <ControlCenter />
        </QueryClientProvider>,
      );
    });
    await flushPromises();

    expect(container.querySelector('[data-testid="control-center-screen"]')).not.toBeNull();
    expect(container.textContent).toContain("Lagos Sovereign FC");
    expect(container.querySelector('[data-testid="home-personal-gtex"]')?.textContent).toContain("25,000");
    expect(container.querySelector('[data-testid="owner-referral-code"]')?.textContent).toBe("GTEX-EXEC-99");

    // 1. Briefing -> 3D Operations destination sync
    const syncBtn = container.querySelector('[data-testid="mock-briefing-select-dest"]') as HTMLButtonElement;
    await act(async () => {
      syncBtn.click();
    });
    expect(container.querySelector('[data-testid="mock-ops-3d"]')?.getAttribute("data-destination")).toBe("boardroom");

    // 2. Capital injection flow
    const amountInput = container.querySelector('[data-testid="club-treasury-amount"]') as HTMLInputElement;
    const submitTreasury = container.querySelector('[data-testid="club-treasury-submit"]') as HTMLButtonElement;
    await act(async () => {
      setNativeValue(amountInput, "1500");
    });
    await act(async () => {
      submitTreasury.click();
    });
    await flushPromises();
    expect(mockApiPost).toHaveBeenCalledWith("/owner/capital/inject", {
      club_id: "club-exec-1",
      amount: 1500,
      currency: "GTEX",
    });

    // 3. Press conference flow
    const pressBtn = container.querySelector('[data-testid="press-conference-btn"]') as HTMLButtonElement;
    await act(async () => {
      pressBtn.click();
    });
    const pressModal = container.querySelector('[data-testid="press-conference-modal"]');
    expect(pressModal).not.toBeNull();
    const pressSubmit = pressModal?.querySelector('button[type="submit"]') as HTMLButtonElement;
    await act(async () => {
      pressSubmit.click();
    });
    await flushPromises();
    expect(mockApiPost).toHaveBeenCalledWith("/owner/clubs/club-exec-1/press-conference", {
      tone: "assertive",
      statement: "We are laser-focused on continental glory and tactical discipline.",
    });

    // 4. Win bonus flow
    const bonusBtn = container.querySelector('[data-testid="pledge-win-bonus-btn"]') as HTMLButtonElement;
    await act(async () => {
      bonusBtn.click();
    });
    const bonusModal = container.querySelector('[data-testid="win-bonus-modal"]');
    expect(bonusModal).not.toBeNull();
    const bonusSubmit = bonusModal?.querySelector('button[type="submit"]') as HTMLButtonElement;
    await act(async () => {
      bonusSubmit.click();
    });
    await flushPromises();
    expect(mockApiPost).toHaveBeenCalledWith("/owner/clubs/club-exec-1/win-bonus", {
      amount_gtex: 5000,
      note: "Victory performance bonus for the starting squad.",
    });

    // 5. World club challenge flow
    const rivalCard = container.querySelector('[data-testid="today-platform-club-rival-9"]');
    expect(rivalCard).not.toBeNull();
    const challengeBtn = Array.from(rivalCard?.querySelectorAll("button") || []).find((b) =>
      b.textContent?.includes("Challenge Match"),
    ) as HTMLButtonElement;
    await act(async () => {
      challengeBtn.click();
    });
    await flushPromises();
    expect(mockApiPost).toHaveBeenCalledWith(
      "/clubs/club-exec-1/challenges",
      expect.objectContaining({ target_club_id: "rival-9" }),
    );
    expect(mockApiPost).toHaveBeenCalledWith("/challenges/chal-77/publish");
  });
});
