import type { Sketch } from "@/lib/object-page";

/**
 * Vector mini map of the object inside the garden. Plain SVG, rendered on the
 * server: it needs no map provider and holds only local metres (no lat/lng).
 * Colours come from theme variables so dark mode works.
 */
export function ObjectMiniMap({
  sketch,
  label,
  colorVar,
}: {
  sketch: Sketch;
  label: string;
  colorVar: string;
}) {
  const u = sketch.unit;
  const { highlight } = sketch;
  return (
    <svg
      viewBox={sketch.viewBox}
      role="img"
      aria-label={label}
      className="aspect-[16/9] w-full rounded-2xl border border-border/70 bg-muted/50"
      preserveAspectRatio="xMidYMid meet"
    >
      {sketch.boundary && (
        <path
          d={sketch.boundary.d}
          fill="var(--card)"
          stroke="var(--border)"
          strokeWidth={u * 1.5}
          strokeLinejoin="round"
        />
      )}
      {sketch.context.map((p, i) => (
        <path
          key={i}
          d={p.d}
          fill={p.open ? "none" : "var(--muted-foreground)"}
          fillOpacity={0.18}
          fillRule="evenodd"
          stroke={p.open ? "var(--muted-foreground)" : "none"}
          strokeOpacity={0.35}
          strokeWidth={p.open ? (p.width ?? 1) : undefined}
        />
      ))}
      {highlight.paths.map((p, i) => (
        <path
          key={i}
          d={p.d}
          fill={p.open ? "none" : colorVar}
          fillOpacity={0.55}
          fillRule="evenodd"
          stroke={colorVar}
          strokeWidth={p.open ? Math.max(p.width ?? 0, u * 2.5) : u * 2.5}
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      ))}
      {highlight.circle && (
        <>
          <circle
            cx={highlight.circle.cx}
            cy={highlight.circle.cy}
            r={highlight.circle.r + u * 3}
            fill={colorVar}
            fillOpacity={0.2}
          />
          <circle
            cx={highlight.circle.cx}
            cy={highlight.circle.cy}
            r={highlight.circle.r}
            fill={colorVar}
            stroke="var(--background)"
            strokeWidth={u * 1.5}
          />
        </>
      )}
    </svg>
  );
}
