// Server side CoinGecko reads. The API key stays on the server: it is read
// from COINGECKO_API_KEY and never sent to the browser. Without a key the
// public host is used keyless.

const KEY = process.env.COINGECKO_API_KEY;
const HOST = KEY ? "https://pro-api.coingecko.com/api/v3" : "https://api.coingecko.com/api/v3";

async function cg(path: string): Promise<unknown> {
  const res = await fetch(`${HOST}${path}`, {
    headers: KEY ? { "x-cg-pro-api-key": KEY } : {},
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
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
  const now = Math.floor(Date.now() / 1000);
  for (const id of ["solana", "usd-coin"] as const) {
    const entry = data?.[id];
    if (!entry || !Number.isFinite(entry.ngn) || entry.ngn <= 0 ||
      !Number.isSafeInteger(Math.round(entry.ngn * 1_000_000)) ||
      !Number.isSafeInteger(entry.last_updated_at) ||
      entry.last_updated_at! <= 0 || now - entry.last_updated_at! > 600 || entry.last_updated_at! > now + 60) {
      throw new Error("CoinGecko returned a stale or invalid rate");
    }
  }
  return {
    sol: { ngn: data.solana.ngn, change24h: Number.isFinite(data.solana.ngn_24h_change) ? data.solana.ngn_24h_change! : null },
    usdc: { ngn: data["usd-coin"].ngn, change24h: Number.isFinite(data["usd-coin"].ngn_24h_change) ? data["usd-coin"].ngn_24h_change! : null },
    updatedAt: Math.min(data.solana.last_updated_at!, data["usd-coin"].last_updated_at!),
    source: KEY ? "CoinGecko Pro API" : "CoinGecko public API",
  };
}

export interface ChartJson {
  prices: [number, number][];
  source: string;
}

export async function fetchChart(coingeckoId: string): Promise<ChartJson> {
  if (coingeckoId !== "solana" && coingeckoId !== "usd-coin") throw new Error("Unsupported market asset");
  const data = (await cg(
    `/coins/${coingeckoId}/market_chart?vs_currency=ngn&days=7`,
  )) as { prices: [number, number][] };
  const prices = data?.prices;
  if (!Array.isArray(prices) || prices.length < 4 || prices.some((point, index) =>
    !Array.isArray(point) || point.length !== 2 || !Number.isFinite(point[0]) ||
    !Number.isFinite(point[1]) || point[1] <= 0 ||
    (index > 0 && point[0] <= prices[index - 1][0]),
  ) || prices.at(-1)![0] < Date.now() - 3 * 3600_000 || prices.at(-1)![0] > Date.now() + 60_000 ||
    prices.at(-1)![0] - prices[0][0] < 72 * 3600_000) {
    throw new Error("CoinGecko returned an incomplete or stale volatility chart");
  }
  return { prices: data.prices, source: KEY ? "CoinGecko Pro API" : "CoinGecko public API" };
}
