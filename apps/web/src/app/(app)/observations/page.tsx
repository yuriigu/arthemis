import { Suspense } from "react";
import { ObservationList } from "@/features/observations/observation-list";
import {
  getSession,
  getProject,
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
  const [projectDetails, periodGroups] = await Promise.all([
    Promise.all(projects.map((project) => getProject(project.id, token))),
    Promise.all(projects.map((project) => listMonitoringPeriods(project.id, token))),
  ]);
  const projectNameByIndicatorId = new Map(
    projectDetails.flatMap((project) =>
      project.activities.flatMap((activity) =>
        activity.indicators.map((indicator) => [indicator.id, project.name] as const),
      ),
    ),
  );
  const indicatorsWithProjects = indicators.map((indicator) => ({
    ...indicator,
    projectName: projectNameByIndicatorId.get(indicator.id),
  }));
  const periods = periodGroups.flat();

  return (
    <section className="w-full space-y-6">
      <ObservationList
        observations={observations}
        indicators={indicatorsWithProjects}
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
