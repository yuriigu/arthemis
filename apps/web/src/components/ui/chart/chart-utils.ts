import type {
  LineChartDataPoint,
  LineChartSeries,
} from "@/components/ui/chart";

export interface ProjectLifetimeRange {
  lifetimeStart: string | null;
  lifetimeEnd: string | null;
}

export function parseEndOfDayUtc(dateString: string | null): number {
  if (!dateString) return Number.POSITIVE_INFINITY;
  const parsed = Date.parse(dateString);
  if (!Number.isFinite(parsed)) return Number.POSITIVE_INFINITY;
  const d = new Date(parsed);
  return Date.UTC(
    d.getUTCFullYear(),
    d.getUTCMonth(),
    d.getUTCDate(),
    23,
    59,
    59,
    999,
  );
}

export function isProjectActiveAt(
  project: ProjectLifetimeRange,
  timestamp: number,
): boolean {
  const start = project.lifetimeStart
    ? Date.parse(project.lifetimeStart)
    : Number.NEGATIVE_INFINITY;
  const end = parseEndOfDayUtc(project.lifetimeEnd);
  return (
    (Number.isFinite(start) ? start : Number.NEGATIVE_INFINITY) <= timestamp &&
    end >= timestamp
  );
}

export function getChartBounds(
  data: LineChartDataPoint[],
  series: LineChartSeries[],
) {
  const values = data.flatMap((point) =>
    series.flatMap(({ key }) => {
      const value = point[key];
      return typeof value === "number" && Number.isFinite(value) ? [value] : [];
    }),
  );
  const rawMin = Math.min(0, ...values);
  const rawMax = Math.max(0, ...values);
  const span = rawMax - rawMin;
  const step = span <= 4 ? 1 : Math.ceil(span / 4);
  const min = rawMin < 0 ? Math.floor(rawMin / step) * step : 0;
  const max = Math.max(
    min + 3,
    Math.ceil((rawMax + (span === 0 ? 3 : 0)) / step) * step,
  );
  return { min, max, step };
}

export function getIntegerTicks(max: number, step: number, min = 0): number[] {
  const safeStep = Math.max(1, Math.round(step));
  const count = Math.max(1, Math.round((max - min) / safeStep));
  return Array.from(
    { length: count + 1 },
    (_, index) => min + index * safeStep,
  );
}

export function formatChartDate(
  value: Date,
  locale = "pt-BR",
  includeYear = false,
) {
  const month = value
    .toLocaleDateString(locale, { month: "short", timeZone: "UTC" })
    .replace(/\.$/, "")
    .toUpperCase();
  if (!includeYear) return month;
  const shortYear = String(value.getUTCFullYear()).slice(-2);
  return `${month}/${shortYear}`;
}

export function formatTooltipMonth(value: Date, locale = "pt-BR") {
  const formatted = value.toLocaleDateString(locale, {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  return formatted.charAt(0).toUpperCase() + formatted.slice(1);
}
