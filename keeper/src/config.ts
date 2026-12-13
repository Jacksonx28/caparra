import path from "node:path";
import { fileURLToPath } from "node:url";
import { PublicKey } from "@solana/web3.js";

const here = path.dirname(fileURLToPath(import.meta.url));

export const DEFAULT_PROGRAM_ID = "GYHZyx4WvJbbEiMjg2PQji6wf2jaSdzjNFhUfHd3hf8j";
export const DEFAULT_RPC_URL = "https://api.devnet.solana.com";
export const DEFAULT_POLL_MS = 30_000;
export const DEFAULT_GRACE_SECONDS = 24 * 60 * 60;

export interface KeeperConfig {
  rpcUrl: string;
  programId: PublicKey;
  /** Path only. The keypair file itself is read once at startup and never logged. */
  keypairPath: string;
  pollMs: number;
  /** Time after window_end before an additional held alert; retries continue. */
  graceSeconds: number;
  snapshotsPath: string;
  idlPath: string;
  coingeckoApiKey?: string;
  /** Optional approved app merchant distinct from the keeper. Public key only. */
  demoMerchant?: PublicKey;
  /** 0 means run forever. */
  maxPasses: number;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): KeeperConfig {
  const keypairPath = env.KEEPER_KEYPAIR_PATH;
  if (!keypairPath) {
    throw new Error(
      "KEEPER_KEYPAIR_PATH is not set. Point it at the keeper keypair JSON file (path only; the keeper never logs key material).",
    );
  }
  return {
    rpcUrl: env.SOLANA_RPC_URL ?? DEFAULT_RPC_URL,
    programId: new PublicKey(env.CAPARRA_PROGRAM_ID ?? DEFAULT_PROGRAM_ID),
    keypairPath,
    pollMs: integerEnv(env.KEEPER_POLL_MS, DEFAULT_POLL_MS, 1, "KEEPER_POLL_MS"),
    graceSeconds: integerEnv(env.KEEPER_GRACE_SECONDS, DEFAULT_GRACE_SECONDS, 0, "KEEPER_GRACE_SECONDS"),
    snapshotsPath:
      env.KEEPER_SNAPSHOTS_PATH ?? path.join(here, "..", "snapshots", "snapshots.jsonl"),
    idlPath: env.CAPARRA_IDL_PATH ?? path.join(here, "..", "..", "target", "idl", "caparra.json"),
    coingeckoApiKey: env.COINGECKO_API_KEY || undefined,
    demoMerchant: env.CAPARRA_DEMO_MERCHANT ? new PublicKey(env.CAPARRA_DEMO_MERCHANT) : undefined,
    maxPasses: integerEnv(env.KEEPER_MAX_PASSES, 0, 0, "KEEPER_MAX_PASSES"),
  };
}

function integerEnv(value: string | undefined, fallback: number, min: number, name: string): number {
  const parsed = value === undefined ? fallback : Number(value);
  if (value === "" || !Number.isSafeInteger(parsed) || parsed < min) {
    throw new Error(`${name} must be an integer of at least ${min}`);
  }
  return parsed;
}

export interface TokenSource {
  symbol: string;
  /** CoinGecko asset id for /simple/price. */
  coingeckoId: string;
  /**
   * Solana token address used for the CoinGecko onchain price read. For
   * canonical mints this is the mint itself. Devnet-only mints are not
   * indexed by CoinGecko's onchain API, so a devnet mint maps to the
   * canonical mainnet mint of the same asset; the asset price is the same
   * CoinGecko asset either way.
   */
  onchainAddress: string;
  note?: string;
}

/**
 * Mint -> price sources. The keeper settles a Paid quote only when its mint
 * is listed here; expiry of unpaid quotes needs no price and works for any
 * mint. Extend at runtime with KEEPER_TOKEN_REGISTRY_JSON (a JSON object of
 * the same shape), so no code change is needed for a new mint.
 */
export const TOKEN_REGISTRY: Record<string, TokenSource> = {
  // Wrapped SOL: the same mint address on devnet and mainnet.
  So11111111111111111111111111111111111111112: {
    symbol: "SOL",
    coingeckoId: "solana",
    onchainAddress: "So11111111111111111111111111111111111111112",
  },
  // Devnet USDC (Circle's devnet mint). Not indexed onchain; the onchain
  // read uses the canonical mainnet USDC mint for the same CoinGecko asset.
  "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU": {
    symbol: "USDC",
    coingeckoId: "usd-coin",
    onchainAddress: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
    note: "devnet mint; onchain read via canonical mainnet USDC mint",
  },
  // Mainnet USDC, for completeness.
  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: {
    symbol: "USDC",
    coingeckoId: "usd-coin",
    onchainAddress: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
  },
};

export function loadTokenRegistry(env: NodeJS.ProcessEnv = process.env): Record<string, TokenSource> {
  const registry = { ...TOKEN_REGISTRY };
  const extra = env.KEEPER_TOKEN_REGISTRY_JSON;
  if (extra) {
    const parsed = JSON.parse(extra) as Record<string, TokenSource>;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("KEEPER_TOKEN_REGISTRY_JSON must be a mint-to-source object");
    }
    for (const [mint, source] of Object.entries(parsed)) {
      new PublicKey(mint);
      if (!source || typeof source !== "object" || typeof source.symbol !== "string" || !source.symbol ||
        typeof source.coingeckoId !== "string" || !/^[a-z0-9-]+$/.test(source.coingeckoId) ||
        typeof source.onchainAddress !== "string") {
        throw new Error(`invalid keeper token source for ${mint}`);
      }
      new PublicKey(source.onchainAddress);
      registry[mint] = source;
    }
  }
  return registry;
}
