"use client";

import type { ApiProvider } from "@/lib/api/types";

export const PROVIDER_META: Record<
  ApiProvider,
  { label: string; short: string; color: string; url: string }
> = {
  modrinth: { label: "Modrinth", short: "MR", color: "#1bd96a", url: "https://modrinth.com" },
  curseforge: { label: "CurseForge", short: "CF", color: "#f16436", url: "https://www.curseforge.com" },
};

export function ProviderBadge({ provider, size = "md" }: { provider: ApiProvider; size?: "sm" | "md" }) {
  const meta = PROVIDER_META[provider];
  return (
    <span
      className="mc-chip"
      style={{
        color: meta.color,
        background: `${meta.color}18`,
        borderColor: `${meta.color}55`,
        fontSize: size === "sm" ? 10 : 11,
        padding: size === "sm" ? "0 5px" : undefined,
        fontWeight: 800,
      }}
      title={meta.label}
    >
      {size === "sm" ? meta.short : meta.label}
    </span>
  );
}
