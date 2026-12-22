import { OBJECT_CATALOG } from "@/lib/garden-objects";
import type { OverviewSketch } from "@/lib/home";

/**
 * Vector mini map of the whole plot. Plain SVG, rendered on the server: it
 * never loads Maps JS, needs no API key and holds only local metres (no
 * lat/lng). It shows no Google imagery, so there is no Google logo or
 * attribution to keep. Colours are theme variables, so dark mode works.
 */
export function HomeMiniMap({ sketch, label }: { sketch: OverviewSketch; label: string }) {
  const u = sketch.unit;
  return (
    <svg
      data-testid="home-mini-map"
      viewBox={sketch.viewBox}
      role="img"
      aria-label={label}
      className="aspect-[16/9] w-full bg-muted/50"
      preserveAspectRatio="xMidYMid meet"
    >
      <path
        d={sketch.boundary.d}
        fill="var(--card)"
        stroke="var(--border)"
        strokeWidth={u * 1.5}
        strokeLinejoin="round"
      />
      {sketch.items.map((item, i) => {
        const color = OBJECT_CATALOG[item.kind].colorVar;
        const lawn = item.kind === "lawn";
        return (
          <g key={i}>
            {item.paths.map((p, j) => (
              <path
                key={j}
                d={p.d}
                fill={p.open ? "none" : color}
                fillOpacity={lawn ? 0.3 : 0.55}
                fillRule="evenodd"
                stroke={color}
                strokeWidth={p.open ? Math.max(p.width ?? 0, u * 1.5) : u}
                strokeOpacity={lawn ? 0.5 : 1}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            ))}
            {item.circle && (
              <circle
                cx={item.circle.cx}
                cy={item.circle.cy}
                r={Math.max(item.circle.r, u * 1.5)}
                fill={color}
                stroke="var(--background)"
                strokeWidth={u}
              />
            )}
          </g>
        );
      })}
    </svg>
  );
}
