import { fetchChain } from "@/lib/server/chain";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const chain = await fetchChain();
    return Response.json(chain);
  } catch (err) {
    return Response.json(
      { error: err instanceof Error ? err.message : "Chain read failed" },
      { status: 502 },
    );
  }
}
