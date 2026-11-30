import { Suspense } from "react";
import { ObservationList } from "@/features/observations/observation-list";
import {
  getSession,
  listIndicators,
  listMonitoringPeriods,
  listProjects,
  listObservations,
  requireAuthToken,
} from "@/lib/api/server";
import {
  createObservationAction,
  deleteObservationAction,
  updateObservationAction,
} from "@/features/observations/actions";

async function ObservationsContent() {
  const token = await requireAuthToken();
  const [indicators, observations, projects, session] = await Promise.all([
    listIndicators(token),
    listObservations(token),
    listProjects(token),
    getSession(token),
  ]);
  const canEdit = session.role !== "visitor";
  const periodGroups = await Promise.all(
    projects.map((project) => listMonitoringPeriods(project.id, token)),
  );
  const periods = periodGroups.flat();

  return (
    <section className="w-full space-y-6">
      <header>
        <h1 className="text-2xl font-semibold">Observações</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Acompanhe observações vinculadas aos indicadores.
        </p>
      </header>
      <ObservationList
        observations={observations}
        indicators={indicators}
        periods={periods}
        createAction={canEdit ? createObservationAction : undefined}
        updateAction={canEdit ? updateObservationAction : undefined}
        deleteAction={canEdit ? deleteObservationAction : undefined}
      />
    </section>
  );
}

export default function ObservationsPage() {
  return (
    <Suspense
      fallback={
        <section
          className="w-full space-y-6"
          aria-busy="true"
          aria-label="Carregando observações"
        >
          <div className="h-8 w-48 animate-pulse rounded bg-muted" />
          <div className="h-24 animate-pulse rounded-lg bg-muted" />
          <div className="h-48 animate-pulse rounded-lg bg-muted" />
        </section>
      }
    >
      <ObservationsContent />
    </Suspense>
  );
}
