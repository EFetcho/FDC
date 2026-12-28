"use client";

export default function PrintButton() {
  return (
    <button className="primary no-print" type="button" onClick={() => window.print()}>
      Print / Save PDF
    </button>
  );
}
