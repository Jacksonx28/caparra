"use client";

import { buildEvents } from "@/lib/events";
import { useChain } from "@/lib/hooks";
import { GuaranteeStrip } from "./Ledger";

export default function HomeStrip() {
  const { data } = useChain();
  return <GuaranteeStrip events={buildEvents(data)} />;
}
