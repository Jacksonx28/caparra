"use client";

import { useEffect, useState } from "react";
import type { ChainJson } from "./types";
import type { RatesJson } from "./server/coingecko";

export type { RatesJson };

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`${url} returned ${res.status}`);
  return (await res.json()) as T;
}

function usePolled<T>(url: string | null, ms: number) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!url) return;
    let alive = true;
    const load = async () => {
      try {
        const json = await getJson<T>(url);
        if (alive) {
          setData(json);
          setError(null);
        }
      } catch (err) {
        if (alive) setError(err instanceof Error ? err.message : "Load failed");
      }
    };
    load();
    const timer = setInterval(load, ms);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [url, ms]);
  return { data, error };
}

export function useRates() {
  return usePolled<RatesJson>("/api/rates", 30_000);
}

export function useChain() {
  return usePolled<ChainJson>("/api/chain", 20_000);
}

export function useChart(coingeckoId: string) {
  return usePolled<{ prices: [number, number][]; source: string }>(
    `/api/chart?id=${coingeckoId}`,
    120_000,
  );
}
