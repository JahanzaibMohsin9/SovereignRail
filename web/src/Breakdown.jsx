import React from "react";

// Checked for colour blindness and for contrast on white, in this fixed order.
export const parts = {
  settled: "#0c7a5b",
  outstanding: "#3987e5",
  unclaimed: "#c98500",
  returned: "#8a6fd1",
};
export const Swatch = ({ of }) => (
  <svg className="swatch" width="10" height="10" aria-hidden="true">
    <rect width="10" height="10" rx="3" fill={parts[of]} />
  </svg>
);
const percent = (n) =>
  n > 0 && n < 0.01 ? "under 1%" : Math.round(n * 100) + "%";
export const share = (part, whole) =>
  Number(whole) ? percent(part / whole) : "0%";

/** Where every unit is, as one bar. The table below it is its legend. */
export function StatusBar({ rows, total, label }) {
  let at = 0;
  const shown = rows
    .filter(([, amount]) => Number(amount) > 0)
    .map(([key, amount, name]) => {
      const width = (amount / total) * 100;
      const x = at;
      at += width;
      return { key, name, x, width };
    });
  return (
    <svg className="statusbar" role="img" aria-label={label}>
      {shown.map(({ key, name, x, width }) => (
        <g key={key}>
          <rect x={x + "%"} width={width + "%"} height="100%" fill={parts[key]}>
            <title>{name}</title>
          </rect>
          {x > 0 && <rect x={x + "%"} width="2" height="100%" fill="white" />}
        </g>
      ))}
    </svg>
  );
}

/** One shop's part of all payments. */
export const ShopBar = ({ part }) => (
  <svg className="shopbar" aria-hidden="true">
    <rect
      width={Math.max(part * 100, 1) + "%"}
      height="100%"
      rx="4"
      fill={parts.settled}
    />
    <rect width="4" height="100%" fill={parts.settled} />
  </svg>
);
