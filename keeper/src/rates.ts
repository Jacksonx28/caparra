/**
 * CoinGecko rate reads. Two cross-checks per settlement, per KEEPER.md:
 *
 * 1. /simple/price on the CoinGecko API host. With COINGECKO_API_KEY set
 *    that is the Pro host (pro-api.coingecko.com, x-cg-pro-api-key header);
 *    without a key it is the public host (api.coingecko.com), keyless.
 * 2. The CoinGecko onchain token price: the deepest Solana pool for the
 *    token on CoinGecko's onchain API, converted from USD to NGN with the
 *    USDC/NGN simple price (USDC is the NGN-quoted dollar reference the
 *    API itself returns). If the onchain endpoint on the configured host
 *    refuses (the public host gates onchain data behind a key), the same
 *    read falls back to GeckoTerminal, CoinGecko's public onchain API,
 *    which serves the identical pool data shape.
 *
 * Raw responses are returned alongside the parsed rate so the keeper can
 * publish them in the snapshot record; a settlement is never made on a
 * rate whose evidence is not recorded.
 */

export interface SimplePriceResult {
  /** NGN per token. */
  ngn: number;
  /** NGN per USDC, fetched in the same call; the USD->NGN reference. */
  usdNgn: number;
  raw: unknown;
  endpoint: string;
  fetchedAt: string;
  assetUpdatedAt: number;
  usdReferenceUpdatedAt: number;
  responseDate: string | null;
  responseAgeSeconds: number | null;
}

export interface OnchainPriceResult {
  /** NGN per token. */
  ngn: number;
  /** USD per token as reported by the pool. */
  usd: number;
  poolAddress: string;
  reserveUsd: number;
  raw: unknown;
  endpoint: string;
  fetchedAt: string;
  responseDate: string | null;
  responseAgeSeconds: number | null;
}

interface PoolAttributes {
  base_token_price_usd?: string;
  quote_token_price_usd?: string;
  reserve_in_usd?: string;
  address?: string;
}

interface PoolEntry {
  attributes?: PoolAttributes;
  relationships?: {
    base_token?: { data?: { id?: string } };
    quote_token?: { data?: { id?: string } };
  };
}

export class CoinGeckoRates {
  private readonly base: string;
  private readonly headers: Record<string, string>;
  private readonly fetcher: typeof fetch;
  private readonly now: () => number;
  private readonly maxAgeSeconds: number;

  constructor(apiKey?: string, options: {
    fetcher?: typeof fetch;
    now?: () => number;
    maxAgeSeconds?: number;
  } = {}) {
    this.fetcher = options.fetcher ?? fetch;
    this.now = options.now ?? Date.now;
    this.maxAgeSeconds = options.maxAgeSeconds ?? 300;
    if (!Number.isFinite(this.maxAgeSeconds) || this.maxAgeSeconds <= 0) {
      throw new Error("maxAgeSeconds must be positive and finite");
    }
    if (apiKey) {
      this.base = "https://pro-api.coingecko.com/api/v3";
      this.headers = { "x-cg-pro-api-key": apiKey, accept: "application/json" };
    } else {
      this.base = "https://api.coingecko.com/api/v3";
      this.headers = { accept: "application/json" };
    }
  }

  private async getJson(url: string, headers: Record<string, string>) {
    // Hard timeout: a fetch that never resolves would wedge the keeper's
    // sequential pass loop forever (observed live on Day 5: one hung
    // request through the proxy stalled settlement past a window end).
    // Timing out turns the hang into a rates_unavailable record and a
    // retry on the next pass.
    const res = await this.fetcher(url, {
      headers: { ...headers, "cache-control": "no-cache" },
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new Error(`GET ${url} -> HTTP ${res.status} ${body.slice(0, 200)}`);
    }
    const now = this.now();
    const responseDate = res.headers.get("date");
    const ageHeader = res.headers.get("age");
    const responseAgeSeconds = ageHeader === null ? null : Number(ageHeader);
    if (responseAgeSeconds !== null && (
      !Number.isFinite(responseAgeSeconds) || responseAgeSeconds < 0 ||
      responseAgeSeconds > this.maxAgeSeconds
    )) throw new Error("price response has an invalid or stale cache age");
    if (responseDate !== null) {
      const timestamp = Date.parse(responseDate);
      if (!Number.isFinite(timestamp) || now - timestamp > this.maxAgeSeconds * 1_000 ||
        timestamp - now > 30_000) throw new Error("price response has an invalid or stale date");
    }
    return {
      raw: await res.json() as unknown,
      fetchedAt: new Date(now).toISOString(),
      responseDate,
      responseAgeSeconds,
    };
  }

  /** /simple/price for the asset plus usd-coin, in one call. */
  async simplePriceNgn(coingeckoId: string): Promise<SimplePriceResult> {
    const ids = coingeckoId === "usd-coin" ? "usd-coin" : `${coingeckoId},usd-coin`;
    const url = `${this.base}/simple/price?ids=${encodeURIComponent(ids)}&vs_currencies=ngn&include_last_updated_at=true`;
    const response = await this.getJson(url, this.headers);
    const raw = response.raw as Record<
      string,
      { ngn?: number; last_updated_at?: number } | undefined
    >;
    const ngn = raw?.[coingeckoId]?.ngn;
    const usdNgn = raw?.["usd-coin"]?.ngn;
    if (typeof ngn !== "number" || !Number.isFinite(ngn) || !(ngn > 0) ||
      typeof usdNgn !== "number" || !Number.isFinite(usdNgn) || !(usdNgn > 0)) {
      throw new Error(`simple/price returned no usable NGN rate for ${coingeckoId}`);
    }
    const assetUpdatedAt = raw?.[coingeckoId]?.last_updated_at;
    const usdReferenceUpdatedAt = raw?.["usd-coin"]?.last_updated_at;
    for (const updatedAt of [assetUpdatedAt, usdReferenceUpdatedAt]) {
      const nowSeconds = this.now() / 1_000;
      if (typeof updatedAt !== "number" || !Number.isSafeInteger(updatedAt) || updatedAt <= 0 ||
        nowSeconds - updatedAt > this.maxAgeSeconds || updatedAt - nowSeconds > 30) {
        throw new Error("simple/price returned a missing, stale or future update timestamp");
      }
    }
    return { ...response, ngn, usdNgn, endpoint: url,
      assetUpdatedAt: assetUpdatedAt!, usdReferenceUpdatedAt: usdReferenceUpdatedAt! };
  }

  /**
   * CoinGecko onchain token price in NGN: deepest pool for the token on
   * Solana, USD price converted at usdNgn.
   */
  async onchainPriceNgn(onchainAddress: string, usdNgn: number): Promise<OnchainPriceResult> {
    if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(onchainAddress)) {
      throw new Error("invalid Solana price-source address");
    }
    if (!Number.isFinite(usdNgn) || usdNgn <= 0) {
      throw new Error("invalid NGN conversion reference");
    }
    const attempts: Array<{ endpoint: string; headers: Record<string, string> }> = [
      {
        endpoint: `${this.base}/onchain/networks/solana/tokens/${onchainAddress}/pools?page=1`,
        headers: this.headers,
      },
      {
        endpoint: `https://api.geckoterminal.com/api/v2/networks/solana/tokens/${onchainAddress}/pools?page=1`,
        headers: { accept: "application/json" },
      },
    ];
    let lastError: unknown = null;
    for (const attempt of attempts) {
      try {
        const response = await this.getJson(attempt.endpoint, attempt.headers);
        const raw = response.raw as {
          data?: PoolEntry[];
        };
        const pools = raw?.data;
        if (!Array.isArray(pools)) throw new Error("onchain price response has no pool array");
        let best: { usd: number; reserveUsd: number; poolAddress: string } | null = null;
        for (const pool of pools) {
          const attrs = pool.attributes ?? {};
          const reserveUsd = Number(attrs.reserve_in_usd ?? 0);
          const baseId = pool.relationships?.base_token?.data?.id ?? "";
          const quoteId = pool.relationships?.quote_token?.data?.id ?? "";
          let usd: number | undefined;
          if (baseId === `solana_${onchainAddress}`) {
            usd = Number(attrs.base_token_price_usd);
          } else if (quoteId === `solana_${onchainAddress}`) {
            usd = Number(attrs.quote_token_price_usd);
          }
          if (usd !== undefined && Number.isFinite(usd) && usd > 0 &&
            Number.isFinite(reserveUsd) && reserveUsd > 0 &&
            typeof attrs.address === "string" && attrs.address.length > 0) {
            if (!best || reserveUsd > best.reserveUsd) {
              best = { usd, reserveUsd, poolAddress: attrs.address ?? "" };
            }
          }
        }
        if (!best) {
          throw new Error(`no priced Solana pool found for token ${onchainAddress}`);
        }
        const ngn = best.usd * usdNgn;
        if (!Number.isFinite(ngn) || ngn <= 0) throw new Error("invalid converted onchain NGN price");
        return {
          ...response,
          ngn,
          usd: best.usd,
          poolAddress: best.poolAddress,
          reserveUsd: best.reserveUsd,
          endpoint: attempt.endpoint,
        };
      } catch (err) {
        lastError = err;
      }
    }
    throw lastError instanceof Error ? lastError : new Error(String(lastError));
  }
}
