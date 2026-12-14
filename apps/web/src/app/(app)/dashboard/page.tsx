import { Suspense } from "react";
import { unstable_rethrow } from "next/navigation";
import { connection } from "next/server";
import { MetricCard } from "@/components/ui/chart";
import {
  getCurrentTimestamp,
  listIndicators,
  listOrganizations,
  listProjects,
  listProjectsCreditData,
  requireAuthToken,
  type Indicator,
  type Organization,
  type ProjectSummary,
} from "@/lib/api/server";
import type { ProjectCreditData } from "@/lib/types";
import { isProjectActiveAt } from "@/components/ui/chart/chart-utils";
import { DashboardCharts } from "@/features/dashboard/dashboard-charts";

async function DashboardContent() {
  const token = await requireAuthToken();
  await connection();

  let projects: ProjectSummary[] = [];
  let organizations: Organization[] = [];
  let indicators: Indicator[] = [];
  let projectCredits: ProjectCreditData[] = [];
  let apiError: string | null = null;

  try {
    [projects, organizations, indicators] = await Promise.all([
      listProjects(token),
      listOrganizations(token),
      listIndicators(token),
    ]);
    projectCredits = await listProjectsCreditData(projects, token);
  } catch (error) {
    unstable_rethrow(error);
    apiError =
      error instanceof Error && error.message
        ? error.message
        : "Não foi possível comunicar com a API do Arthemis.";
  }

  const now = getCurrentTimestamp();
  const activeProjects = projects.filter((project) => isProjectActiveAt(project, now));

  return (
    <section className="space-y-8">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard title="Projetos" value={apiError ? "—" : projects.length} />
        <MetricCard
          title="Projetos ativos"
          value={apiError ? "—" : activeProjects.length}
        />
        <MetricCard
          title="Organizações"
          value={apiError ? "—" : organizations.length}
        />
        <MetricCard
          title="Indicadores"
          value={apiError ? "—" : indicators.length}
        />
      </div>
      <DashboardCharts
        projects={projects}
        creditData={projectCredits}
        apiError={apiError}
        asOf={now}
      />
    </section>
  );
}

export default function DashboardPage() {
  return (
    <Suspense
      fallback={
        <section className="space-y-8" aria-busy="true" aria-label="Carregando painel">
          <div className="h-12 animate-pulse rounded-lg bg-muted" />
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {Array.from({ length: 4 }, (_, index) => (
              <div key={index} className="h-28 animate-pulse rounded-lg bg-muted" />
            ))}
          </div>
          <div className="grid gap-5 xl:grid-cols-[2fr_1fr]">
            <div className="h-80 animate-pulse rounded-lg bg-muted" />
            <div className="h-80 animate-pulse rounded-lg bg-muted" />
          </div>
        </section>
      }
    >
      <DashboardContent />
    </Suspense>
  );
}
