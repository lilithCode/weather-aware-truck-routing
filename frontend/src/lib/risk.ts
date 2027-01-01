import type { LayerKey, RiskKey } from "../types";

export const RISKS: { key: RiskKey; label: string; color: string }[] = [
  { key: "low", label: "Low", color: "#2b9a72" },
  { key: "moderate", label: "Moderate", color: "#e8b90f" },
  { key: "high", label: "High", color: "#ef7a1a" },
  { key: "severe", label: "Severe", color: "#d0252f" },
  { key: "no_travel", label: "No travel", color: "#64157a" },
];

export const RISK = Object.fromEntries(RISKS.map((risk) => [risk.key, risk])) as Record<
  RiskKey,
  (typeof RISKS)[number]
>;

/** Legend text only. The server does the actual scoring. */
export const LAYERS: { key: LayerKey; label: string; limits: string[] | null; unit: string }[] = [
  { key: "risk", label: "Overall risk", limits: null, unit: "" },
  { key: "wind", label: "Wind", limits: ["<25", "25+", "35+", "45+", "55+"], unit: "mph" },
  {
    key: "rain",
    label: "Rain",
    limits: ["<0.10", "0.10+", "0.25+", "0.50+", ">1.00"],
    unit: "in/hr",
  },
  { key: "snow", label: "Snow", limits: ["<0.5", "0.5+", "1.0+", "2.0+", ">3.0"], unit: "in/hr" },
];
