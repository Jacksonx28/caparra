import { fetchChart } from "@/lib/server/coingecko";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id") ?? "solana";
  if (id !== "solana" && id !== "usd-coin") {
    return Response.json({ error: "Unsupported asset" }, { status: 400 });
  }
  try {
    const chart = await fetchChart(id);
    return Response.json(chart);
  } catch (err) {
    return Response.json(
      { error: err instanceof Error ? err.message : "Chart read failed" },
      { status: 502 },
    );
  }
}
