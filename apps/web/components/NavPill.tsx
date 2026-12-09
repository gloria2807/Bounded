"use client";

import type { StockAsset } from "@bounded/shared";
import { Pill } from "./ui";

export function NavPill({ status }: { status: StockAsset["nav"]["status"] }) {
  return <Pill tone={status === "fresh" ? "green" : status === "stale" ? "amber" : "red"}>{status === "fresh" ? "Fresh" : status === "stale" ? "Stale" : "No NAV"}</Pill>;
}
