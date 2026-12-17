"use client";

import { useWallet } from "@solana/wallet-adapter-react";

export default function DisconnectWallet({ className = "" }: { className?: string }) {
  const { connected, disconnect } = useWallet();
  if (!connected) return null;
  return (
    <button
      type="button"
      onClick={() => disconnect().catch(() => {})}
      className={`inline-flex min-h-11 items-center gap-2 rounded-full border border-line bg-paper px-4 text-sm font-semibold text-ink hover:bg-cream ${className}`}
    >
      <i className="fa-solid fa-plug-circle-xmark" aria-hidden />
      Disconnect
    </button>
  );
}
