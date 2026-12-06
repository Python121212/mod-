"use client";

import type { ProviderChoice } from "@/lib/api/client";
import type { ApiProvider } from "@/lib/api/types";
import { PROVIDER_META } from "./ProviderBadge";

/**
 * 検索する配布元を選ぶボタン群。
 * 「両方」を先頭に置き、Modrinth / CurseForge 単独も選べる。
 *
 * CurseForge は API キーが必要なので、未設定のときは
 * その旨をツールチップで伝える（押せなくはしない：設定される可能性がある）。
 */
export function ProviderToggle({
  value,
  onChange,
  curseforgeReady,
  size = "md",
  ja = true,
}: {
  value: ProviderChoice;
  onChange: (next: ProviderChoice) => void;
  /** CurseForge のキーが設定されているか（分からないときは undefined） */
  curseforgeReady?: boolean;
  size?: "sm" | "md";
  ja?: boolean;
}) {
  const bothOn = value === "both";
  const cfDisabledHint = curseforgeReady === false;

  const btnClass = `mc-btn ${size === "sm" ? "mc-btn-sm" : ""}`;

  return (
    <div role="group" aria-label={ja ? "検索する配布元" : "Search source"} style={{ display: "flex", gap: 4 }}>
      {/* 両方（Modrinth + CurseForge） */}
      <button
        type="button"
        className={btnClass}
        onClick={() => onChange("both")}
        aria-pressed={bothOn}
        title={
          cfDisabledHint
            ? ja
              ? "両方: CurseForge のAPIキーが未設定のため、Modrinth の結果のみ表示されます"
              : "Both: CurseForge API key is not set, so only Modrinth results appear"
            : ja
              ? "Modrinth と CurseForge を同時に検索"
              : "Search Modrinth and CurseForge together"
        }
        style={
          bothOn
            ? { background: "var(--mc-accent)", borderColor: "var(--mc-accent)", color: "#0b0d12" }
            : { color: "var(--mc-muted)" }
        }
      >
        {ja ? "両方" : "Both"}
      </button>

      {(["modrinth", "curseforge"] as ApiProvider[]).map((p) => {
        const meta = PROVIDER_META[p];
        const on = value === p;
        const isCf = p === "curseforge";
        return (
          <button
            key={p}
            type="button"
            className={btnClass}
            onClick={() => onChange(p)}
            aria-pressed={on}
            title={
              isCf && cfDisabledHint
                ? ja
                  ? "CurseForge APIキーが未設定です"
                  : "CurseForge API key is not set"
                : meta.label
            }
            style={
              on
                ? { background: meta.color, borderColor: meta.color, color: "#0b0d12" }
                : { color: isCf && cfDisabledHint ? "var(--mc-dim)" : "var(--mc-muted)" }
            }
          >
            {meta.label}
            {isCf && cfDisabledHint ? " (未設定)" : ""}
          </button>
        );
      })}
    </div>
  );
}

/** 結果ヘッダーなどに出す「いまどこを検索したか」の短い説明 */
export function providerChoiceLabel(choice: ProviderChoice, ja = true): string {
  if (choice === "both") return ja ? "Modrinth + CurseForge" : "Modrinth + CurseForge";
  return PROVIDER_META[choice].label;
}
