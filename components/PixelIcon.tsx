import { ITEM_ART, type PixelArt } from "@/lib/pixelarts";

type Props = {
  art: PixelArt | string;
  size?: number;
  className?: string;
  title?: string;
};

/**
 * ピクセルアートを CSS グリッドで描画する。
 * SVG の <rect> を並べるより軽く、拡大してもジャギらない（pixelated）。
 */
export function PixelIcon({ art, size = 32, className = "", title }: Props) {
  const parsed: PixelArt | undefined = typeof art === "string" ? ITEM_ART[art] : art;
  if (!parsed) return <span className={`inline-block ${className}`} style={{ width: size, height: size }} />;

  const n = parsed.rows[0]?.length ?? parsed.size;
  const cells: { x: number; y: number; color: string }[] = [];
  parsed.rows.forEach((row, y) => {
    [...row].forEach((ch, x) => {
      const color = parsed.palette[ch];
      if (color) cells.push({ x, y, color });
    });
  });

  return (
    <span
      className={`inline-block shrink-0 ${className}`}
      style={{ width: size, height: size }}
      aria-hidden={title ? undefined : true}
      role={title ? "img" : undefined}
      aria-label={title}
    >
      <svg
        viewBox={`0 0 ${n} ${n}`}
        width={size}
        height={size}
        shapeRendering="crispEdges"
        style={{ imageRendering: "pixelated", display: "block" }}
      >
        {cells.map((c, i) => (
          <rect key={i} x={c.x} y={c.y} width={1} height={1} fill={c.color} />
        ))}
      </svg>
    </span>
  );
}
