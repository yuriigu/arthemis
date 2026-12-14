"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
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
  { key: "qhaGross", label: "Qha", color: "var(--chart-3)" },
  { key: "nc", label: "Créditos (NC)", color: "var(--chart-1)" },
  { key: "buffer", label: "Buffer", color: "var(--chart-4)" },
  {
    key: "nnc",
    label: "Créditos líquidos (NNC)",
    color: "var(--chart-5)",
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
  apiError?: string | null;
  asOf: number;
}

export function DashboardCharts({
  projects,
  creditData = [],
  apiError = null,
  asOf,
}: DashboardChartsProps) {
  const router = useRouter();
  const [period, setPeriod] = useState<Period>("All");
  const [selectedProjectId, setSelectedProjectId] =
    useState<string>(ALL_PROJECTS);

  const selectedProjectsCreditData = useMemo(() => {
    if (selectedProjectId === ALL_PROJECTS) return creditData;
    return creditData.filter((item) => item.projectId === selectedProjectId);
  }, [creditData, selectedProjectId]);

  const erroredProjects = useMemo(
    () => selectedProjectsCreditData.filter((item) => Boolean(item.error)),
    [selectedProjectsCreditData],
  );

  const loadedProjects = useMemo(
    () => selectedProjectsCreditData.filter((item) => !item.error),
    [selectedProjectsCreditData],
  );

  const allPeriodsInSelection = useMemo(
    () => loadedProjects.flatMap((project) => project.periods),
    [loadedProjects],
  );

  const allCalculatedPeriodsInSelection = useMemo(
    () => getUniqueCalculatedPeriods(allPeriodsInSelection),
    [allPeriodsInSelection],
  );

  const filteredMonitoringPeriods = useMemo(
    () =>
      allPeriodsInSelection.filter((monitoringPeriod) =>
        isMonitoringPeriodInRange(monitoringPeriod, period, asOf),
      ),
    [allPeriodsInSelection, asOf, period],
  );

  const displayedCalculatedPeriods = useMemo(
    () => getUniqueCalculatedPeriods(filteredMonitoringPeriods),
    [filteredMonitoringPeriods],
  );

  const uncalculatedPeriodsInRange = useMemo(() => {
    const seenIds = new Set<string>();
    return filteredMonitoringPeriods.filter((item) => {
      if (seenIds.has(item.id) || item.creditResult) return false;
      seenIds.add(item.id);
      return true;
    });
  }, [filteredMonitoringPeriods]);

  const projectsWithoutPeriods = useMemo(
    () => loadedProjects.filter((project) => project.periods.length === 0),
    [loadedProjects],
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

  const hasTotalApiFailure =
    Boolean(apiError) ||
    (selectedProjectsCreditData.length > 0 &&
      erroredProjects.length === selectedProjectsCreditData.length);
  const hasPartialApiFailure =
    !hasTotalApiFailure && erroredProjects.length > 0;

  const calculatedCount = displayedCalculatedPeriods.length;
  const uncalculatedCount = uncalculatedPeriodsInRange.length;
  const withoutPeriodsCount = projectsWithoutPeriods.length;

  let emptyMessage = "Nenhum resultado de créditos disponível para exibição.";
  let emptyAction: ReactNode = null;
  let netCreditsDescription =
    "Sem resultados de créditos calculados para os filtros selecionados.";

  if (hasTotalApiFailure) {
    const detail = apiError ?? erroredProjects[0]?.error;
    emptyMessage =
      "Não foi possível carregar os resultados de créditos pela API. Verifique se o serviço está disponível e tente novamente.";
    emptyAction = (
      <Button
        type="button"
        size="sm"
        variant="outline"
        onClick={() => router.refresh()}
      >
        Tentar novamente
      </Button>
    );
    netCreditsDescription = detail
      ? `Indisponível devido a falha na API (${detail}). Recarregue para tentar novamente.`
      : "Indisponível devido a falha na comunicação com a API.";
  } else if (projects.length === 0) {
    emptyMessage =
      "Nenhum projeto cadastrado no momento. Cadastre um projeto e seus períodos de monitoramento para acompanhar os créditos.";
    emptyAction = (
      <Link
        href="/projects"
        className="inline-flex h-9 items-center justify-center rounded-md border border-input bg-background px-3 text-sm font-medium text-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
      >
        Ir para projetos
      </Link>
    );
    netCreditsDescription =
      "Cadastre um projeto e calcule seus períodos de monitoramento para visualizar o total acumulado.";
  } else if (allPeriodsInSelection.length === 0) {
    emptyMessage = selectedProjectName
      ? `O projeto ${selectedProjectName} ainda não possui períodos de monitoramento cadastrados. Cadastre um período na página do projeto para habilitar o cálculo de créditos.`
      : "Nenhum projeto possui períodos de monitoramento cadastrados. Acesse um projeto para cadastrar o primeiro período.";
    emptyAction = (
      <Link
        href={
          selectedProjectId === ALL_PROJECTS
            ? "/projects"
            : `/projects/${selectedProjectId}`
        }
        className="inline-flex h-9 items-center justify-center rounded-md border border-input bg-background px-3 text-sm font-medium text-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
      >
        {selectedProjectId === ALL_PROJECTS ? "Ver projetos" : "Abrir projeto"}
      </Link>
    );
    netCreditsDescription = selectedProjectName
      ? "Este projeto ainda não possui períodos de monitoramento cadastrados."
      : "Nenhum período de monitoramento cadastrado nos projetos.";
  } else if (allCalculatedPeriodsInSelection.length === 0) {
    const totalPeriodsCount = allPeriodsInSelection.length;
    emptyMessage = selectedProjectName
      ? `O projeto ${selectedProjectName} possui ${totalPeriodsCount} ${totalPeriodsCount === 1 ? "período de monitoramento" : "períodos de monitoramento"}, mas nenhum resultado de créditos calculado. Registre as observações e execute o cálculo de créditos para visualizar os indicadores.`
      : `Existem ${totalPeriodsCount} ${totalPeriodsCount === 1 ? "período de monitoramento cadastrado" : "períodos de monitoramento cadastrados"}, mas nenhum possui resultado de créditos calculado. Execute o cálculo nos projetos para visualizar os indicadores.`;
    emptyAction = (
      <Link
        href={
          selectedProjectId === ALL_PROJECTS
            ? "/projects"
            : `/projects/${selectedProjectId}`
        }
        className="inline-flex h-9 items-center justify-center rounded-md border border-input bg-background px-3 text-sm font-medium text-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
      >
        {selectedProjectId === ALL_PROJECTS ? "Ver projetos" : "Abrir projeto"}
      </Link>
    );
    netCreditsDescription =
      "Há períodos cadastrados, mas sem resultado de créditos calculado (não contabilizados como zero).";
  } else if (calculatedCount === 0) {
    emptyMessage =
      uncalculatedCount > 0
        ? `No intervalo selecionado (${PERIOD_LABELS[period]}), há ${uncalculatedCount} ${uncalculatedCount === 1 ? "período" : "períodos"} sem resultado de créditos calculado. Selecione "All" para consultar os períodos já calculados.`
        : `Nenhum período com créditos calculados no intervalo selecionado (${PERIOD_LABELS[period]}). Selecione "All" para visualizar todo o histórico disponível.`;
    emptyAction =
      period !== "All" ? (
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => setPeriod("All")}
        >
          Ver todo o histórico
        </Button>
      ) : null;
    netCreditsDescription = `Nenhum período com créditos calculados no recorte selecionado (${PERIOD_LABELS[period]}).`;
  } else {
    netCreditsDescription = `Soma de NNC em ${calculatedCount} ${calculatedCount === 1 ? "período exibido" : "períodos exibidos"} · ${selectedProjectName ?? "Todos os projetos"} (${PERIOD_LABELS[period]}).`;
  }

  const partialAvailabilityParts: string[] = [];
  if (calculatedCount > 0 && uncalculatedCount > 0) {
    partialAvailabilityParts.push(
      `${uncalculatedCount} ${uncalculatedCount === 1 ? "período sem resultado calculado" : "períodos sem resultado calculado"}`,
    );
  }
  if (
    calculatedCount > 0 &&
    selectedProjectId === ALL_PROJECTS &&
    withoutPeriodsCount > 0
  ) {
    partialAvailabilityParts.push(
      `${withoutPeriodsCount} ${withoutPeriodsCount === 1 ? "projeto sem períodos de monitoramento" : "projetos sem períodos de monitoramento"}`,
    );
  }

  return (
    <div className="space-y-5">
      {(hasTotalApiFailure || hasPartialApiFailure) && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-foreground"
        >
          <div className="space-y-0.5">
            <p className="mb-0! font-semibold text-foreground">
              {hasTotalApiFailure
                ? "Falha na comunicação com a API"
                : "Resultados parcialmente disponíveis (falha parcial na API)"}
            </p>
            <p className="mb-0! text-xs text-foreground/80">
              {hasTotalApiFailure
                ? `${apiError ?? erroredProjects[0]?.error ?? "Não foi possível consultar os resultados de créditos."} Verifique se a API está ativa e clique em "Tentar novamente".`
                : `Não foi possível carregar os créditos de ${erroredProjects.length} ${erroredProjects.length === 1 ? "projeto" : "projetos"} (${erroredProjects.map((item) => item.projectName).join(", ")}). Os valores exibidos consideram apenas os projetos carregados.`}
            </p>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => router.refresh()}
          >
            Tentar novamente
          </Button>
        </div>
      )}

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
        className="border-primary/40 bg-primary/5 dark:bg-primary/10"
      />

      {partialAvailabilityParts.length > 0 && (
        <div
          role="status"
          className="rounded-lg border border-border bg-secondary/60 px-4 py-2.5 text-xs text-secondary-foreground"
        >
          <strong className="font-semibold text-foreground">
            Resultados parcialmente disponíveis:{" "}
          </strong>
          {partialAvailabilityParts.join(" e ")} no recorte atual — ausências de
          cálculo não são representadas nem somadas como zero.
        </div>
      )}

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
        emptyMessage={emptyMessage}
        emptyAction={emptyAction}
        headerActions={
          creditData.length > 0 ? (
            <Select
              aria-label="Filtrar projeto"
              value={selectedProjectId}
              onChange={(event) => setSelectedProjectId(event.target.value)}
              className="h-8 w-full text-xs sm:w-56"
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

