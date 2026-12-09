import { fetchRates } from "@/lib/server/coingecko";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const rates = await fetchRates();
    return Response.json(rates);
  } catch (err) {
    return Response.json(
      { error: err instanceof Error ? err.message : "Rate read failed" },
      { status: 502 },
    );
  }
}
