export default function Sparkline({
  values,
  color = "#2f7d59",
  className = "",
}: {
  values: number[];
  color?: string;
  className?: string;
}) {
  const data = values.length >= 2 ? values : [0, 0];
  const width = 112;
  const height = 36;
  const pad = 3;
  const min = Math.min(...data);
  const max = Math.max(...data);
  const span = max - min || 1;
  const points = data.map((value, index) => {
    const x = pad + (index / (data.length - 1)) * (width - pad * 2);
    const y = height - pad - ((value - min) / span) * (height - pad * 2);
    return { x, y };
  });
  const line = points.map((point) => `${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(" ");
  const area = `${pad},${height - pad} ${line} ${width - pad},${height - pad}`;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className={`h-9 w-28 overflow-visible ${className}`}
      aria-hidden="true"
    >
      <polygon points={area} fill={color} opacity="0.09" />
      <polyline
        points={line}
        fill="none"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
      <circle
        cx={points[points.length - 1].x}
        cy={points[points.length - 1].y}
        r="2.6"
        fill={color}
        stroke="#fffdf9"
        strokeWidth="1.4"
      />
    </svg>
  );
}
