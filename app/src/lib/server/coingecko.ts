// Server side CoinGecko reads. The API key stays on the server: it is read
// from COINGECKO_API_KEY and never sent to the browser. Without a key the
// public host is used keyless.

const KEY = process.env.COINGECKO_API_KEY;
const HOST = KEY ? "https://pro-api.coingecko.com/api/v3" : "https://api.coingecko.com/api/v3";

async function cg(path: string): Promise<unknown> {
  const res = await fetch(`${HOST}${path}`, {
    headers: KEY ? { "x-cg-pro-api-key": KEY } : {},
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error(`CoinGecko ${path} failed with ${res.status}`);
  }
  return res.json();
}

export interface RatesJson {
  sol: { ngn: number; change24h: number | null };
  usdc: { ngn: number; change24h: number | null };
  updatedAt: number;
  source: string;
}

export async function fetchRates(): Promise<RatesJson> {
  const data = (await cg(
    "/simple/price?ids=solana,usd-coin&vs_currencies=ngn&include_24hr_change=true&include_last_updated_at=true",
  )) as {
    solana: { ngn: number; ngn_24h_change?: number; last_updated_at?: number };
    "usd-coin": { ngn: number; ngn_24h_change?: number; last_updated_at?: number };
  };
  return {
    sol: { ngn: data.solana.ngn, change24h: data.solana.ngn_24h_change ?? null },
    usdc: { ngn: data["usd-coin"].ngn, change24h: data["usd-coin"].ngn_24h_change ?? null },
    updatedAt: data.solana.last_updated_at ?? Math.floor(Date.now() / 1000),
    source: KEY ? "CoinGecko Pro API" : "CoinGecko public API",
  };
}

export interface ChartJson {
  prices: [number, number][];
  source: string;
}

export async function fetchChart(coingeckoId: string): Promise<ChartJson> {
  const data = (await cg(
    `/coins/${coingeckoId}/market_chart?vs_currency=ngn&days=7`,
  )) as { prices: [number, number][] };
  return { prices: data.prices, source: KEY ? "CoinGecko Pro API" : "CoinGecko public API" };
}
