/**
 * CoinGecko rate reads. Two independent reads per settlement, per KEEPER.md:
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

  constructor(apiKey?: string) {
    if (apiKey) {
      this.base = "https://pro-api.coingecko.com/api/v3";
      this.headers = { "x-cg-pro-api-key": apiKey, accept: "application/json" };
    } else {
      this.base = "https://api.coingecko.com/api/v3";
      this.headers = { accept: "application/json" };
    }
  }

  private async getJson(url: string, headers: Record<string, string>): Promise<unknown> {
    // Hard timeout: a fetch that never resolves would wedge the keeper's
    // sequential pass loop forever (observed live on Day 5: one hung
    // request through the proxy stalled settlement past a window end).
    // Timing out turns the hang into a rates_unavailable record and a
    // retry on the next pass.
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(20_000) });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new Error(`GET ${url} -> HTTP ${res.status} ${body.slice(0, 200)}`);
    }
    return res.json();
  }

  /** /simple/price for the asset plus usd-coin, in one call. */
  async simplePriceNgn(coingeckoId: string): Promise<SimplePriceResult> {
    const ids = coingeckoId === "usd-coin" ? "usd-coin" : `${coingeckoId},usd-coin`;
    const url = `${this.base}/simple/price?ids=${ids}&vs_currencies=ngn`;
    const raw = (await this.getJson(url, this.headers)) as Record<
      string,
      { ngn?: number } | undefined
    >;
    const ngn = raw?.[coingeckoId]?.ngn;
    const usdNgn = raw?.["usd-coin"]?.ngn;
    if (typeof ngn !== "number" || !(ngn > 0) || typeof usdNgn !== "number" || !(usdNgn > 0)) {
      throw new Error(`simple/price returned no usable NGN rate for ${coingeckoId}`);
    }
    return { ngn, usdNgn, raw, endpoint: url };
  }

  /**
   * CoinGecko onchain token price in NGN: deepest pool for the token on
   * Solana, USD price converted at usdNgn.
   */
  async onchainPriceNgn(onchainAddress: string, usdNgn: number): Promise<OnchainPriceResult> {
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
        const raw = (await this.getJson(attempt.endpoint, attempt.headers)) as {
          data?: PoolEntry[];
        };
        const pools = raw?.data ?? [];
        let best: { usd: number; reserveUsd: number; poolAddress: string } | null = null;
        for (const pool of pools) {
          const attrs = pool.attributes ?? {};
          const reserveUsd = Number(attrs.reserve_in_usd ?? 0);
          const baseId = pool.relationships?.base_token?.data?.id ?? "";
          const quoteId = pool.relationships?.quote_token?.data?.id ?? "";
          let usd: number | undefined;
          if (baseId.endsWith(onchainAddress)) {
            usd = Number(attrs.base_token_price_usd);
          } else if (quoteId.endsWith(onchainAddress)) {
            usd = Number(attrs.quote_token_price_usd);
          }
          if (usd !== undefined && Number.isFinite(usd) && usd > 0) {
            if (!best || reserveUsd > best.reserveUsd) {
              best = { usd, reserveUsd, poolAddress: attrs.address ?? "" };
            }
          }
        }
        if (!best) {
          throw new Error(`no priced Solana pool found for token ${onchainAddress}`);
        }
        return {
          ngn: best.usd * usdNgn,
          usd: best.usd,
          poolAddress: best.poolAddress,
          reserveUsd: best.reserveUsd,
          raw,
          endpoint: attempt.endpoint,
        };
      } catch (err) {
        lastError = err;
      }
    }
    throw lastError instanceof Error ? lastError : new Error(String(lastError));
  }
}
