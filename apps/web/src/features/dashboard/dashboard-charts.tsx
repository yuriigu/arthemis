"use client";

import { useMemo, useState } from "react";
import {
  LineChart,
  MetricCard,
  PieChart,
  type LineChartDataPoint,
} from "@/components/ui/chart";
import { isProjectActiveAt, parseEndOfDayUtc } from "@/components/ui/chart/chart-utils";
import { Select } from "@/components/ui/select";
import type { MonitoringPeriod, ProjectCreditData } from "@/lib/types";

interface Project {
  id: string;
  name: string;
  lifetimeStart: string | null;
  lifetimeEnd: string | null;
}

const periods = ["1M", "1Y", "All"] as const;
type Period = (typeof periods)[number];

const PERIOD_LABELS: Record<Period, string> = {
  "1M": "Último mês",
  "1Y": "Último ano",
  All: "Todo o histórico",
};

const ALL_PROJECTS = "all";

const creditSeries = [
  { key: "qhaGross", label: "Qha", color: "var(--chart-1)" },
  { key: "nc", label: "Créditos (NC)", color: "var(--color-sage-green-600)" },
  { key: "buffer", label: "Buffer", color: "var(--chart-2)" },
  {
    key: "nnc",
    label: "Créditos líquidos (NNC)",
    color: "var(--color-sage-green-450)",
  },
];

function getPeriodWindowStart(period: Period, asOf: number): number | null {
  if (period === "All") return null;

  const now = new Date(asOf);
  if (period === "1M") {
    return Date.UTC(
      now.getUTCFullYear(),
      now.getUTCMonth() - 1,
      now.getUTCDate(),
      0,
      0,
      0,
      0,
    );
  }

  return Date.UTC(
    now.getUTCFullYear() - 1,
    now.getUTCMonth(),
    now.getUTCDate(),
    0,
    0,
    0,
    0,
  );
}

function isMonitoringPeriodInRange(
  monitoringPeriod: MonitoringPeriod,
  period: Period,
  asOf: number,
): boolean {
  const windowStart = getPeriodWindowStart(period, asOf);
  if (windowStart === null) return true;

  const start = Date.parse(monitoringPeriod.startDate);
  const end = parseEndOfDayUtc(monitoringPeriod.endDate);
  if (!Number.isFinite(start)) return false;

  return start <= asOf && end >= windowStart;
}

function getUniqueCalculatedPeriods(
  monitoringPeriods: MonitoringPeriod[],
): MonitoringPeriod[] {
  const seenPeriodIds = new Set<string>();
  const uniquePeriods: MonitoringPeriod[] = [];

  for (const item of monitoringPeriods) {
    if (seenPeriodIds.has(item.id) || !item.creditResult) continue;
    seenPeriodIds.add(item.id);
    uniquePeriods.push(item);
  }

  return uniquePeriods.sort((a, b) => {
    const startDiff = Date.parse(a.startDate) - Date.parse(b.startDate);
    if (startDiff !== 0) return startDiff;
    return Date.parse(a.endDate) - Date.parse(b.endDate);
  });
}

function buildCreditChartData(
  calculatedPeriods: MonitoringPeriod[],
): LineChartDataPoint[] {
  const pointsByDate = new Map<
    string,
    {
      date: Date;
      qhaGross: number;
      nc: number;
      buffer: number;
      nnc: number;
    }
  >();

  for (const item of calculatedPeriods) {
    if (!item.creditResult) continue;

    const parsedDate = Date.parse(item.endDate || item.startDate);
    if (!Number.isFinite(parsedDate)) continue;

    const date = new Date(parsedDate);
    const dateKey = date.toISOString().slice(0, 10);
    const existing = pointsByDate.get(dateKey);

    if (existing) {
      existing.qhaGross += item.creditResult.qhaGross;
      existing.nc += item.creditResult.nc;
      existing.buffer += item.creditResult.buffer;
      existing.nnc += item.creditResult.nnc;
    } else {
      pointsByDate.set(dateKey, {
        date,
        qhaGross: item.creditResult.qhaGross,
        nc: item.creditResult.nc,
        buffer: item.creditResult.buffer,
        nnc: item.creditResult.nnc,
      });
    }
  }

  return Array.from(pointsByDate.values()).sort(
    (a, b) => a.date.getTime() - b.date.getTime(),
  );
}

export interface DashboardChartsProps {
  projects: Project[];
  creditData?: ProjectCreditData[];
  asOf: number;
}

export function DashboardCharts({
  projects,
  creditData = [],
  asOf,
}: DashboardChartsProps) {
  const [period, setPeriod] = useState<Period>("All");
  const [selectedProjectId, setSelectedProjectId] =
    useState<string>(ALL_PROJECTS);

  const selectedProjectsCreditData = useMemo(() => {
    if (selectedProjectId === ALL_PROJECTS) return creditData;
    return creditData.filter((item) => item.projectId === selectedProjectId);
  }, [creditData, selectedProjectId]);

  const filteredMonitoringPeriods = useMemo(
    () =>
      selectedProjectsCreditData
        .flatMap((project) => project.periods)
        .filter((monitoringPeriod) =>
          isMonitoringPeriodInRange(monitoringPeriod, period, asOf),
        ),
    [asOf, period, selectedProjectsCreditData],
  );

  const displayedCalculatedPeriods = useMemo(
    () => getUniqueCalculatedPeriods(filteredMonitoringPeriods),
    [filteredMonitoringPeriods],
  );

  const creditChartData = useMemo(
    () => buildCreditChartData(displayedCalculatedPeriods),
    [displayedCalculatedPeriods],
  );

  const accumulatedNetCredits = useMemo(() => {
    if (displayedCalculatedPeriods.length === 0) return null;

    return displayedCalculatedPeriods.reduce(
      (total, item) => total + (item.creditResult?.nnc ?? 0),
      0,
    );
  }, [displayedCalculatedPeriods]);

  const projectChartData = useMemo(() => {
    if (projects.length === 0) return [];

    const now = new Date(asOf);
    const currentYear = now.getUTCFullYear();
    const currentMonth = now.getUTCMonth();

    const earliestStart = projects.reduce<number | null>((earliest, project) => {
      if (!project.lifetimeStart) return earliest;
      const start = Date.parse(project.lifetimeStart);
      return Number.isFinite(start) ? Math.min(earliest ?? start, start) : earliest;
    }, null);

    const historyMonths =
      earliestStart === null
        ? 12
        : Math.max(
            12,
            (currentYear - new Date(earliestStart).getUTCFullYear()) * 12 +
              currentMonth -
              new Date(earliestStart).getUTCMonth() +
              1,
          );

    const months = period === "1M" ? 1 : period === "1Y" ? 12 : historyMonths;

    return Array.from({ length: months }, (_, index) => {
      const monthOffset = currentMonth - months + index + 1;
      const monthStartUtc = Date.UTC(currentYear, monthOffset, 1, 0, 0, 0, 0);
      const monthEndUtc = Date.UTC(currentYear, monthOffset + 1, 0, 23, 59, 59, 999);
      const date = new Date(monthStartUtc);
      const targetYear = date.getUTCFullYear();
      const targetMonth = date.getUTCMonth();

      const starts = projects.filter((project) => {
        if (!project.lifetimeStart) return false;
        const parsed = Date.parse(project.lifetimeStart);
        if (!Number.isFinite(parsed)) return false;
        const start = new Date(parsed);
        return (
          start.getUTCFullYear() === targetYear &&
          start.getUTCMonth() === targetMonth
        );
      }).length;

      const active = projects.filter((project) => {
        const start = project.lifetimeStart
          ? Date.parse(project.lifetimeStart)
          : Number.NEGATIVE_INFINITY;
        const end = parseEndOfDayUtc(project.lifetimeEnd);
        const validStart = Number.isFinite(start) ? start : Number.NEGATIVE_INFINITY;
        return validStart <= monthEndUtc && end >= monthStartUtc;
      }).length;

      return { date, novos: starts, ativos: active };
    });
  }, [asOf, period, projects]);

  const active = projects.filter((project) => isProjectActiveAt(project, asOf)).length;
  const completed = Math.max(0, projects.length - active);

  const selectedProjectName =
    selectedProjectId === ALL_PROJECTS
      ? null
      : creditData.find((item) => item.projectId === selectedProjectId)
          ?.projectName ??
        projects.find((project) => project.id === selectedProjectId)?.name ??
        null;

  const calculatedCount = displayedCalculatedPeriods.length;
  const netCreditsDescription =
    accumulatedNetCredits === null
      ? "Sem resultados de créditos calculados para os filtros selecionados."
      : `Soma de NNC em ${calculatedCount} ${calculatedCount === 1 ? "período exibido" : "períodos exibidos"} · ${selectedProjectName ?? "Todos os projetos"} (${PERIOD_LABELS[period]}).`;

  return (
    <div className="space-y-5">
      <MetricCard
        title="Total acumulado de créditos líquidos (NNC)"
        value={
          <span className="tabular-nums">
            {accumulatedNetCredits === null
              ? "—"
              : accumulatedNetCredits.toLocaleString("pt-BR")}
          </span>
        }
        description={netCreditsDescription}
        className="border-primary/40 bg-primary/5"
      />

      <LineChart
        title="Créditos de biodiversidade por período"
        description={
          selectedProjectName
            ? `Indicadores calculados (Qha, NC, Buffer e NNC) para ${selectedProjectName}.`
            : "Evolução cronológica de Qha, Créditos (NC), Buffer e Créditos líquidos (NNC) por período."
        }
        data={creditChartData}
        series={creditSeries}
        selectedPeriod={period}
        periodOptions={periods}
        onPeriodChange={(value) => {
          if (periods.includes(value as Period)) setPeriod(value as Period);
        }}
        headerActions={
          creditData.length > 0 ? (
            <Select
              aria-label="Filtrar projeto"
              value={selectedProjectId}
              onChange={(event) => setSelectedProjectId(event.target.value)}
              className="h-8 w-56 text-xs"
            >
              <option value={ALL_PROJECTS}>Todos os projetos</option>
              {creditData.map((item) => (
                <option key={item.projectId} value={item.projectId}>
                  {item.projectName}
                </option>
              ))}
            </Select>
          ) : null
        }
      />

      <div className="grid gap-5 xl:grid-cols-[2fr_1fr]">
        <LineChart
          title="Projetos ao longo do tempo"
          description="Projetos iniciados e vigentes em cada mês."
          data={projectChartData}
          series={[
            { key: "novos", label: "Iniciados", color: "var(--chart-1)" },
            { key: "ativos", label: "Vigentes", color: "var(--chart-2)" },
          ]}
          selectedPeriod={period}
          periodOptions={periods}
          onPeriodChange={(value) => {
            if (periods.includes(value as Period)) setPeriod(value as Period);
          }}
        />
        <PieChart
          title="Situação dos projetos"
          description="Proporção atual entre projetos em vigência e encerrados."
          slices={[
            { label: "Vigentes", value: active, color: "var(--chart-1)" },
            { label: "Encerrados", value: completed, color: "var(--chart-2)" },
          ]}
          emptySliceNote={
            projects.length > 0 && completed === 0
              ? "Nenhum projeto encerrado até o momento — todos os projetos cadastrados estão vigentes."
              : undefined
          }
        />
      </div>
    </div>
  );
}

