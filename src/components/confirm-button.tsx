"use client";

import { useState } from "react";

/** Zweistufiger Knopf statt Browser-Dialog: erst klicken, dann bestätigen */
export function ConfirmButton({ children, message, className }: { children: React.ReactNode; message: string; className?: string }) {
  const [armed, setArmed] = useState(false);
  if (!armed) {
    return <button type="button" className={className} onClick={() => setArmed(true)}>{children}</button>;
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <span className="text-sm">{message}</span>
      <button className={className}>Ja</button>
      <button type="button" className="btn-secondary" onClick={() => setArmed(false)}>Abbrechen</button>
    </span>
  );
}
