import { clock, miles } from "../lib/format";
import { RISK } from "../lib/risk";
import type { Checkpoint } from "../types";
import RiskTag from "./RiskTag";

export default function CheckpointDetails({ checkpoint }: { checkpoint: Checkpoint }) {
  const { mile, eta, timezone, risk, reason } = checkpoint;
  return (
    <div className="details" style={{ borderTopColor: RISK[risk].color }}>
      <p className="details-title">
        Mile {miles(mile)} <RiskTag risk={risk} />
      </p>
      <p>{reason}</p>
      <dl>
        <dt>Truck arrives</dt>
        <dd>{clock(eta, timezone, true)}</dd>
        <dt>Wind</dt>
        <dd>
          {checkpoint.wind_mph} mph <small>gusts {checkpoint.gust_mph}</small>
        </dd>
        <dt>Rain</dt>
        <dd>{checkpoint.rain_in_hr.toFixed(2)} in/hr</dd>
        <dt>Snow</dt>
        <dd>{checkpoint.snow_in_hr.toFixed(2)} in/hr</dd>
      </dl>
    </div>
  );
}
