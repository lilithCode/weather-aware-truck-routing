import type { Road } from "../types";

const INTERSTATE =
  "M20 37C9 32 3 25 3 14.5 3 10.5 4 7.5 5.5 5c3 1.5 6.5 1.5 9.3-.4C16.5 3.6 18.5 3 20 3s3.5.6 5.2 1.6C28 6.5 31.5 6.5 34.5 5 36 7.5 37 10.5 37 14.5 37 25 31 32 20 37Z";
const US_HIGHWAY =
  "M20 37c-3-3-7-3.5-10.500-5C5 30 3.500 26 4 22c.5-4 2.500-7 1-11l4-6c3 2 7 2 11-1 4 3 8 3 11 1l4 6c-1.500 4 .5 7 1 11 .5 4-1 8-5.500 10-3.500 1.500-7.500 2-10.500 5Z";

/** The road signs drivers already look for: interstate, US highway, or a plain state marker. */
export default function RoadShield({ road }: { road: Road }) {
  const { system, number } = road;
  const size = number.length > 2 ? 12.5 : 16;
  const name =
    system === "I"
      ? `Interstate ${number}`
      : system === "US"
        ? `US Highway ${number}`
        : `${system} ${number}`;
  return (
    <svg className="shield" viewBox="0 0 40 40" role="img" aria-label={name}>
      {system === "I" && (
        <>
          <path d={INTERSTATE} fill="#12427f" />
          <path
            d="M3.3 12C3.700 9 4.500 6.700 5.500 5c3 1.500 6.500 1.500 9.300-.4C16.500 3.600 18.500 3 20 3s3.500.6 5.200 1.600C28 6.500 31.500 6.500 34.500 5c1 1.700 1.800 4 2.200 7Z"
            fill="#b3202c"
          />
          <path d={INTERSTATE} fill="none" stroke="#fff" strokeWidth="2" />
        </>
      )}
      {system === "US" && <path d={US_HIGHWAY} fill="#fff" stroke="#1d2327" strokeWidth="2" />}
      {system !== "I" && system !== "US" && (
        <rect
          x="3"
          y="6"
          width="34"
          height="28"
          rx="6"
          fill="#fff"
          stroke="#1d2327"
          strokeWidth="2"
        />
      )}
      <text
        x="20"
        y={system === "I" ? 27.5 : 26}
        textAnchor="middle"
        fontSize={size}
        fontWeight="700"
        fill={system === "I" ? "#fff" : "#1d2327"}
      >
        {number}
      </text>
    </svg>
  );
}
