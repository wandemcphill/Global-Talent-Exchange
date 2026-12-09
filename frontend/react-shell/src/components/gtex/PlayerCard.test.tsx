declare const describe: any;
declare const test: any;
declare const expect: any;

import React from "react";
import {
  PlayerCard,
  tierOf,
  posShort,
  TIERS,
  resolvePlayerFallback,
  buildSilhouetteDataUri,
} from "./PlayerCard";
import { RegenCard, RegenPotentialBar, resolveRegenFallback, formatGtexCoin } from "./RegenCard";

describe("PlayerCard & RegenCard Logic and Element Rendering Suite", () => {
  test("posShort normalizes positions accurately", () => {
    expect(posShort("goalkeeper")).toBe("GK");
    expect(posShort("GK")).toBe("GK");
    expect(posShort("defender")).toBe("DEF");
    expect(posShort("central midfielder")).toBe("CM");
    expect(posShort("striker")).toBe("ST");
    expect(posShort("centre-back")).toBe("CB");
    expect(posShort("attacking midfielder")).toBe("AM");
    expect(posShort(undefined)).toBe("-");
    expect(posShort("")).toBe("-");
    expect(posShort("LW / LM / AM / ST")).toBe("LW");
  });

  test("tierOf categorizes ratings into Standard, Elite, Regen, and reserves Legendary strictly for genuine legends", () => {
    expect(tierOf(94).name).toBe("Elite");
    expect(tierOf(85).name).toBe("Elite");
    expect(tierOf(84).name).toBe("Elite");
    expect(tierOf(75).name).toBe("Elite");
    expect(tierOf(74).name).toBe("Standard");
    expect(tierOf(62).name).toBe("Standard");
    expect(tierOf(65, true).name).toBe("Regen");
    expect(tierOf(98, false, true).name).toBe("Legendary");
    expect(tierOf(80, false, true).name).toBe("Legendary");
  });

  test("formatGtexCoin formats thousands, millions, and values cleanly", () => {
    expect(formatGtexCoin(1500000)).toBe("1.50M");
    expect(formatGtexCoin(45000)).toBe("45.0K");
    expect(formatGtexCoin(500)).toBe("500");
    expect(formatGtexCoin(undefined)).toBe("-");
  });

  test("resolvePlayerFallback & resolveRegenFallback select position-specific art", () => {
    expect(resolvePlayerFallback("GK")).toBe(buildSilhouetteDataUri("GK"));
    expect(resolvePlayerFallback("DEF")).toBe(buildSilhouetteDataUri("DEF"));
    expect(resolvePlayerFallback("CB")).toBe(buildSilhouetteDataUri("CB"));
    expect(resolvePlayerFallback("MID")).toBe(buildSilhouetteDataUri("MID"));
    expect(resolvePlayerFallback("ST")).toBe(buildSilhouetteDataUri("ST"));

    expect(resolveRegenFallback("GK")).toBe(
      "https://gtex-api-2gtu.onrender.com/generated-media/regen_newgen_faces/new_styles/African/001.png",
    );
    expect(resolveRegenFallback("DEF")).toBe(
      "https://gtex-api-2gtu.onrender.com/generated-media/regen_newgen_faces/new_styles/African/002.png",
    );
    expect(resolveRegenFallback("MID")).toBe(
      "https://gtex-api-2gtu.onrender.com/generated-media/regen_newgen_faces/new_styles/African/003.png",
    );
    expect(resolveRegenFallback("FWD")).toBe(
      "https://gtex-api-2gtu.onrender.com/generated-media/regen_newgen_faces/new_styles/African/004.png",
    );
  });

  test("PlayerCard element creation succeeds for all variants", () => {
    const fullElement = React.createElement(PlayerCard, {
      name: "Erling Haaland",
      rating: 91,
      position: "ST",
      nationality: "Norway",
      club: "Manchester City",
      price: 180000000,
      variant: "full",
    });
    expect(fullElement).toBeDefined();
    expect(fullElement.props.name).toBe("Erling Haaland");
    expect(fullElement.props.rating).toBe(91);

    const compactElement = React.createElement(PlayerCard, {
      name: "Bukayo Saka",
      rating: 86,
      position: "RW",
      variant: "compact",
    });
    expect(compactElement).toBeDefined();

    const thumbElement = React.createElement(PlayerCard, {
      name: "Martin Odegaard",
      rating: 88,
      position: "AM",
      variant: "thumbnail",
    });
    expect(thumbElement).toBeDefined();
  });

  test("RegenCard element creation succeeds with tactics board data", () => {
    const regenElement = React.createElement(RegenCard, {
      name: "Tariq Mansoor",
      rating: 72,
      potential: 90,
      position: "AM",
      nationality: "Ghana",
      generation: 2,
      archetype: "Maestro Playmaker",
      variant: "full",
    });
    expect(regenElement).toBeDefined();
    expect(regenElement.props.name).toBe("Tariq Mansoor");
    expect(regenElement.props.generation).toBe(2);

    const barElement = React.createElement(RegenPotentialBar, {
      current: 72,
      low: 86,
      high: 94,
    });
    expect(barElement).toBeDefined();
    expect(barElement.props.current).toBe(72);
  });
});
