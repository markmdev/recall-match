import React from "react";

export function BrandMark({ size = 28 }) {
  return (
    <svg className="brand-mark" width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <rect className="tile" width="32" height="32" rx="7" />
      <rect className="row" x="9" y="6.5" width="14" height="2.6" rx="1.3" />
      <rect className="row" x="9" y="22.9" width="10" height="2.6" rx="1.3" />
      <rect className="hit" y="11.5" width="32" height="9" />
      <rect className="flag" y="11.5" width="3" height="9" />
      <rect className="serial" x="9" y="14.5" width="10" height="3" rx="1.5" />
      <path className="tick" d="M21.6 16.1l1.8 1.8 3.3-4" />
    </svg>
  );
}
