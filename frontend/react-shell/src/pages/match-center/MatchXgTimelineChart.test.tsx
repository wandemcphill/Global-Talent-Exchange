import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { buildMatchCenterXgTimeline, computeNiceXgCeiling } from "./xgTimelineModel";
import { MatchXgTimelineChart } from "./MatchXgTimelineChart";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("MatchXgTimelineChart (Stage B Zero-SVG Canvas)", () => {
  test("computes cumulative xG steps, momentum crossovers, and rounded ceilings cleanly", () => {
    const model = buildMatchCenterXgTimeline({
      shots: [
        { id: "s1", x: 0.9, y: 0.5, side: "home", outcome: "goal", xg: 0.44, minute: 12, playerName: "Osimhen" },
        { id: "s2", x: 0.12, y: 0.48, side: "away", outcome: "saved", xg: 0.31, minute: 34, playerName: "Striker" },
        { id: "s3", x: 0.88, y: 0.52, side: "home", outcome: "goal", xg: 0.38, minute: 72, playerName: "Mbappe" },
      ],
      narrativeMomentum: [72, 74, 70, 58, 36, 28, 22, 34, 48, 52, 60, 68, 76, 80, 78, 72, 66, 60],
      currentMinute: 72,
      isComplete: true,
    });

    expect(model.series).toHaveLength(91);
    expect(model.activeHomeXg).toBeCloseTo(0.82, 2);
    expect(model.activeAwayXg).toBeCloseTo(0.31, 2);
    expect(model.shiftCount).toBeGreaterThanOrEqual(2);
    expect(computeNiceXgCeiling(0.82)).toBe(1.0);
    expect(computeNiceXgCeiling(2.4)).toBe(3.0);
  });

  test("renders interactive HTML5 canvas with strictly zero SVG elements", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    act(() => {
      root.render(
        <MatchXgTimelineChart
          homeLabel="MSF"
          awayLabel="VAC"
          shots={[
            { id: "s1", x: 0.9, y: 0.5, side: "home", outcome: "goal", xg: 0.42, minute: 14, playerName: "Osimhen" },
          ]}
          narrativeMomentum={[68, 72, 65, 42, 35, 62]}
          currentMinute={28}
          isComplete={false}
        />,
      );
    });

    expect(container.querySelector('[data-testid="match-xg-timeline-panel"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="match-xg-timeline-canvas"]')).not.toBeNull();
    expect(container.querySelectorAll("svg")).toHaveLength(0);

    act(() => {
      root.unmount();
    });
    container.remove();
  });
});
