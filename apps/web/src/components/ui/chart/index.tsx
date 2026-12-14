"use client";

import { useMemo, useState } from "react";
import type { HTMLAttributes, ReactNode } from "react";
import {
  CartesianGrid,
  Cell,
  Line,
  LineChart as RechartsLineChart,
  Pie,
  PieChart as RechartsPieChart,
  ResponsiveContainer,
  Sector,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
  type TooltipContentProps,
} from "recharts";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  formatChartDate,
  formatTooltipMonth,
  getChartBounds,
  getIntegerTicks,
} from "./chart-utils";

export interface LineChartDataPoint {
  date: Date;
  [key: string]: Date | number | null;
}

export interface LineChartSeries {
  key: string;
  label: string;
  color: string;
}

export interface LineChartProps {
  title: string;
  description?: string;
  data: LineChartDataPoint[];
  series: LineChartSeries[];
  footerTitle?: string;
  footerDescription?: string;
  selectedPeriod?: string;
  periodOptions?: readonly string[];
  onPeriodChange?: (period: string) => void;
  headerActions?: ReactNode;
  emptyMessage?: string;
  emptyAction?: ReactNode;
  className?: string;
  dotted?: boolean;
  dateFormat?: "month" | "day";
}

export interface PieChartSlice {
  label: string;
  value: number;
  color: string;
}

export interface PieChartProps {
  title: string;
  description?: string;
  slices: PieChartSlice[];
  totalLabel?: string;
  emptySliceNote?: string;
  footerTitle?: string;
  footerDescription?: string;
  className?: string;
}

export type ChartConfig = Record<string, { label?: string; color?: string }>;

export function ChartContainer({
  className,
  ...props
}: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("w-full", className)} {...props} />;
}

export function ChartTooltip({
  children,
  className,
  ...props
}: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      role="tooltip"
      className={cn("rounded-md border bg-card p-2 text-sm shadow", className)}
      {...props}
    >
      {children}
    </div>
  );
}

export const ChartStyle = () => null;
export { ChartContainer as Container, ChartTooltip as Tooltip };

function formatChartValue(value: number) {
  return value.toLocaleString("pt-BR");
}

function formatProjectCount(count: number) {
  return `${formatChartValue(count)} ${count === 1 ? "projeto" : "projetos"}`;
}

function formatDayLabel(date: Date) {
  return date.toLocaleDateString("pt-BR", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

function formatAxisDate(
  value: string | number,
  dateFormat: "month" | "day",
  includeYear: boolean,
) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";

  if (dateFormat === "month") {
    return formatChartDate(date, "pt-BR", includeYear);
  }

  return date
    .toLocaleDateString("pt-BR", {
      day: "2-digit",
      month: "short",
      ...(includeYear ? { year: "2-digit" as const } : {}),
      timeZone: "UTC",
    })
    .replace(/\.$/, "");
}

type ChartTooltipState = Partial<TooltipContentProps<number, string>>;

function LineChartTooltip({
  active,
  payload,
  label,
  dateFormat,
}: ChartTooltipState & { dateFormat: "month" | "day" }) {
  if (!active || !payload?.length || label === undefined) return null;

  const date = new Date(String(label));
  if (!Number.isFinite(date.getTime())) return null;

  const items = payload.flatMap((entry) => {
    if (typeof entry.value !== "number" || !Number.isFinite(entry.value)) {
      return [];
    }

    return [
      {
        key: String(entry.dataKey ?? entry.name ?? ""),
        label: String(entry.name ?? ""),
        value: entry.value,
        color: entry.color ?? "var(--primary)",
      },
    ];
  });

  if (!items.length) return null;

  return (
    <ChartTooltip className="min-w-44 border-border bg-popover px-3.5 py-2 text-xs text-popover-foreground shadow-lg">
      <p className="mb-1! font-semibold text-foreground">
        {dateFormat === "day" ? formatDayLabel(date) : formatTooltipMonth(date)}
      </p>
      <div className="space-y-1">
        {items.map((item) => (
          <div
            key={item.key}
            className="flex items-center justify-between gap-3"
          >
            <span className="flex items-center gap-1.5 text-muted-foreground">
              <span
                className="size-2 shrink-0 rounded-full ring-1 ring-border/40"
                style={{ backgroundColor: item.color }}
              />
              {item.label}:
            </span>
            <strong className="font-semibold tabular-nums text-foreground">
              {formatChartValue(item.value)}
            </strong>
          </div>
        ))}
      </div>
    </ChartTooltip>
  );
}

export function LineChart({
  title,
  description,
  data,
  series,
  footerTitle,
  footerDescription,
  selectedPeriod,
  periodOptions,
  onPeriodChange,
  headerActions,
  emptyMessage = "Nenhum dado disponível para exibir o histórico.",
  emptyAction,
  className,
  dotted = false,
  dateFormat = "month",
}: LineChartProps) {
  const chartData = useMemo(
    () =>
      data.map(({ date, ...point }) => ({
        ...point,
        date: date.toISOString(),
      })),
    [data],
  );
  const { min, max, step } = getChartBounds(data, series);
  const ticks = getIntegerTicks(max, step, min);
  const yAxisWidth = Math.max(
    36,
    Math.max(...ticks.map((tick) => formatChartValue(tick).length)) * 7 + 12,
  );
  const years = new Set(data.map((row) => row.date.getUTCFullYear()));
  const includeYearInAxis =
    years.size > 1 || data.length > 12 || data.length === 1;
  const labelStep = data.length > 12 ? Math.ceil(data.length / 8) : 1;
  const axisInterval = data.length > 12 ? labelStep - 1 : 0;

  return (
    <Card className={cn("flex flex-col", className)}>
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <CardTitle>{title}</CardTitle>
            {description && (
              <CardDescription className="mt-1">{description}</CardDescription>
            )}
          </div>
          <div className="flex w-full flex-wrap items-center gap-3 sm:w-auto">
            {headerActions}
            {!data.length && (
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-foreground">
                {series.map((item) => (
                  <span
                    key={item.key}
                    className="flex items-center gap-2 text-sm font-medium"
                  >
                    <span
                      className="size-3 shrink-0 rounded-full ring-1 ring-border/40"
                      style={{ backgroundColor: item.color }}
                    />
                    {item.label}
                  </span>
                ))}
              </div>
            )}
            {selectedPeriod && periodOptions?.length && onPeriodChange && (
              <div
                role="group"
                aria-label="Filtro de período"
                className="inline-flex flex-wrap items-center rounded-lg border border-border bg-muted/40 p-0.5"
              >
                {periodOptions.map((period) => {
                  const isSelected = selectedPeriod === period;
                  return (
                    <Button
                      key={period}
                      type="button"
                      size="sm"
                      variant={isSelected ? "default" : "ghost"}
                      aria-pressed={isSelected}
                      className={cn(
                        "h-7 px-2.5 text-xs font-semibold transition-all",
                        !isSelected &&
                          "text-muted-foreground hover:text-foreground",
                      )}
                      onClick={() => onPeriodChange(period)}
                    >
                      {period}
                    </Button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </CardHeader>

      <CardContent className="flex-1 pt-4">
        {data.length ? (
          <div className="space-y-3">
            <div className="flex flex-wrap justify-end gap-x-5 gap-y-2 text-sm font-medium text-foreground">
              {series.map((item) => (
                <span key={item.key} className="flex items-center gap-2">
                  <span
                    className="size-3 shrink-0 rounded-full ring-1 ring-border/40"
                    style={{ backgroundColor: item.color }}
                  />
                  {item.label}
                </span>
              ))}
            </div>
            <div className="h-72 min-w-0 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <RechartsLineChart
                  data={chartData}
                  margin={{ top: 4, right: 12, bottom: 4, left: 0 }}
                  accessibilityLayer
                  aria-label={title}
                >
                  <CartesianGrid
                    vertical={false}
                    stroke="var(--border)"
                    strokeDasharray="4 4"
                  />
                  <XAxis
                    dataKey="date"
                    interval={axisInterval}
                    tickFormatter={(value: string | number) =>
                      formatAxisDate(value, dateFormat, includeYearInAxis)
                    }
                    tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
                    tickLine={false}
                    axisLine={false}
                    tickMargin={8}
                    minTickGap={8}
                  />
                  <YAxis
                    domain={[min, max]}
                    ticks={ticks}
                    allowDecimals={false}
                    tickFormatter={(value: string | number) =>
                      formatChartValue(Number(value))
                    }
                    tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
                    tickLine={false}
                    axisLine={false}
                    tickMargin={8}
                    width={yAxisWidth}
                  />
                  <RechartsTooltip
                    content={<LineChartTooltip dateFormat={dateFormat} />}
                    cursor={{ stroke: "var(--foreground)", strokeOpacity: 0.25 }}
                    isAnimationActive={false}
                  />
                  {series.map((item) => (
                    <Line
                      key={item.key}
                      type="monotone"
                      dataKey={item.key}
                      name={item.label}
                      stroke={item.color}
                      strokeWidth={2.5}
                      strokeDasharray={
                        dotted || data.length === 1 ? "4 3" : undefined
                      }
                      dot={{
                        r: 3.5,
                        fill: item.color,
                        stroke: "var(--card)",
                        strokeWidth: 2,
                      }}
                      activeDot={{
                        r: 5.5,
                        fill: item.color,
                        stroke: "var(--card)",
                        strokeWidth: 2,
                      }}
                      connectNulls={false}
                      isAnimationActive={false}
                    />
                  ))}
                </RechartsLineChart>
              </ResponsiveContainer>
            </div>
          </div>
        ) : (
          <div className="flex h-64 flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-border/60 p-6 text-center">
            <p className="mb-0! max-w-lg text-sm text-muted-foreground">
              {emptyMessage}
            </p>
            {emptyAction}
          </div>
        )}
      </CardContent>

      {(footerTitle || footerDescription) && (
        <CardFooter className="flex-col items-start gap-1 text-sm">
          {footerTitle && <strong>{footerTitle} ↗</strong>}
          {footerDescription && (
            <span className="text-muted-foreground">{footerDescription}</span>
          )}
        </CardFooter>
      )}
    </Card>
  );
}

function PieChartTooltip({
  active,
  payload,
  slices,
  total,
}: ChartTooltipState & { slices: PieChartSlice[]; total: number }) {
  const label = payload?.[0]?.name;
  if (!active || label === undefined || total <= 0) return null;

  const slice = slices.find((item) => item.label === String(label));
  if (!slice) return null;

  const percentage = Math.round((slice.value / total) * 100);

  return (
    <ChartTooltip className="rounded-lg border-border bg-popover px-3 py-1.5 text-xs text-popover-foreground shadow-lg">
      <div className="font-bold tabular-nums">{percentage}%</div>
      <div className="text-[11px] text-muted-foreground">
        {formatProjectCount(slice.value)} · {slice.label}
      </div>
    </ChartTooltip>
  );
}

export function PieChart({
  title,
  description,
  slices,
  totalLabel = "Total de projetos",
  emptySliceNote,
  footerTitle,
  footerDescription,
  className,
}: PieChartProps) {
  const [hoveredLabel, setHoveredLabel] = useState<string | null>(null);

  const sanitizedSlices = slices.map((slice) => ({
    ...slice,
    value: Math.max(0, Number(slice.value) || 0),
  }));
  const total = sanitizedSlices.reduce((sum, slice) => sum + slice.value, 0);
  const chartSlices = sanitizedSlices.filter((slice) => slice.value > 0);

  return (
    <Card className={cn("flex flex-col", className)}>
      <CardHeader className="pb-2">
        <CardTitle>{title}</CardTitle>
        {description && (
          <CardDescription className="mt-1">{description}</CardDescription>
        )}
      </CardHeader>

      <CardContent className="flex flex-1 flex-col justify-between gap-6 pt-2">
        {total > 0 ? (
          <>
            <div className="grid items-center gap-6 sm:grid-cols-[minmax(150px,180px)_1fr]">
              <div className="relative mx-auto size-44">
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-[7%] rounded-full border-[14px] border-muted/60"
                />
                <ResponsiveContainer width="100%" height="100%">
                  <RechartsPieChart
                    accessibilityLayer
                    aria-label={`${title}: ${sanitizedSlices
                      .map((slice) => `${slice.label}: ${slice.value}`)
                      .join(", ")}`}
                  >
                    <Pie
                      data={chartSlices}
                      dataKey="value"
                      nameKey="label"
                      cx="50%"
                      cy="50%"
                      innerRadius="58%"
                      outerRadius="86%"
                      isAnimationActive={false}
                      onMouseEnter={(entry) =>
                        setHoveredLabel(String(entry.name ?? ""))
                      }
                      onMouseLeave={() => setHoveredLabel(null)}
                      shape={(props) => {
                        const label =
                          typeof props.payload?.label === "string"
                            ? props.payload.label
                            : undefined;
                        const isHovered =
                          props.isActive ||
                          (label !== undefined && hoveredLabel === label);
                        const radiusAdjustment = isHovered ? 1.5 : 0;

                        return (
                          <Sector
                            {...props}
                            innerRadius={props.innerRadius - radiusAdjustment}
                            outerRadius={props.outerRadius + radiusAdjustment}
                          />
                        );
                      }}
                    >
                      {chartSlices.map((slice) => (
                        <Cell key={slice.label} fill={slice.color} />
                      ))}
                    </Pie>
                    <RechartsTooltip
                      content={
                        <PieChartTooltip
                          slices={sanitizedSlices}
                          total={total}
                        />
                      }
                      isAnimationActive={false}
                    />
                  </RechartsPieChart>
                </ResponsiveContainer>

                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                  <span className="text-[11px] font-medium text-muted-foreground">
                    {totalLabel}
                  </span>
                  <span className="text-3xl font-bold tracking-tight text-foreground tabular-nums">
                    {total.toLocaleString("pt-BR")}
                  </span>
                </div>
              </div>

              <div className="space-y-3">
                {sanitizedSlices.map((slice) => {
                  const percentage =
                    total > 0 ? Math.round((slice.value / total) * 100) : 0;
                  const isHovered = hoveredLabel === slice.label;
                  return (
                    <div
                      key={slice.label}
                      onMouseEnter={() => setHoveredLabel(slice.label)}
                      onMouseLeave={() => setHoveredLabel(null)}
                      className={cn(
                        "flex cursor-default items-center justify-between gap-3 rounded-lg border border-transparent px-3 py-2 text-sm transition-colors",
                        isHovered
                          ? "border-border bg-muted/50"
                          : "hover:bg-muted/30",
                      )}
                    >
                      <span className="flex items-center gap-2.5 font-medium">
                        <span
                          className="size-3.5 shrink-0 rounded-sm shadow-xs"
                          style={{ backgroundColor: slice.color }}
                        />
                        {slice.label}
                      </span>
                      <div className="flex items-center gap-2.5 tabular-nums">
                        <span className="text-xs text-muted-foreground">
                          {formatProjectCount(slice.value)}
                        </span>
                        <span className="min-w-10 text-right font-semibold text-foreground">
                          {percentage}%
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 border-t border-border/60 pt-4 text-xs">
              {sanitizedSlices.map((slice) => (
                <div key={slice.label} className="space-y-0.5">
                  <span className="text-muted-foreground">{slice.label}</span>
                  <div className="text-sm font-semibold tabular-nums text-foreground">
                    {formatProjectCount(slice.value)}
                  </div>
                </div>
              ))}
              {emptySliceNote && (
                <p className="col-span-2 mb-0! pt-1 text-xs text-muted-foreground">
                  {emptySliceNote}
                </p>
              )}
            </div>
          </>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-border/60 p-6 text-center">
            <div className="grid size-24 place-items-center rounded-full border-8 border-dashed border-muted text-lg font-bold text-muted-foreground">
              0
            </div>
            <p className="mb-0! text-sm text-muted-foreground">
              Sem dados para exibir. Nenhum projeto cadastrado no momento.
            </p>
          </div>
        )}
      </CardContent>

      {(footerTitle || footerDescription) && (
        <CardFooter className="flex-col gap-1 text-sm">
          {footerTitle && <strong>{footerTitle} ↗</strong>}
          {footerDescription && (
            <span className="text-muted-foreground">{footerDescription}</span>
          )}
        </CardFooter>
      )}
    </Card>
  );
}

export function MetricCard({
  title,
  value,
  description,
  className,
}: {
  title: string;
  value: ReactNode;
  description?: string;
  className?: string;
}) {
  return (
    <Card className={className}>
      <CardHeader>
        <CardDescription>{title}</CardDescription>
        <CardTitle className="text-3xl">{value}</CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
      </CardHeader>
    </Card>
  );
}
