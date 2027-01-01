import { RISK } from "../lib/risk";
import type { RiskKey } from "../types";

export default function RiskTag({ risk }: { risk: RiskKey }) {
  return (
    <span className="risk-tag">
      <span className="risk-dot" style={{ background: RISK[risk].color }} />
      {RISK[risk].label}
    </span>
  );
}
