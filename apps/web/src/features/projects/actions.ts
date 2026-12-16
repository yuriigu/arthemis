"use server";

import { revalidatePath } from "next/cache";
import { redirect, unstable_rethrow } from "next/navigation";
import {
  addProjectProponents,
  createActivities,
  createIndicators,
  createLocations,
  createProject,
  deleteProject,
  requireAuthToken,
  requiredFormString,
  requireUuid,
  transitionProject
} from "@/lib/api/server";
import type { ProjectActionState } from "@/lib/types";
import { createMonitoringPeriod, verifyMonitoringPeriod } from "@/lib/api/server";
import { calculateCredits } from "@/lib/api/server";

interface SubmittedProject {
  name: string;
  proponent_id: string;
  lifetime_start: string;
  lifetime_end: string;
  justification: string;
  project_proponents: Array<{ proponent_id: string; role: string }>;
  project_sdgs: string[];
  locations: Array<{
    id: string;
    ecosystem: string;
    extent_ha: number | string;
    country: string;
    position: unknown;
  }>;
  activities: Array<{
    id: string;
    name: string;
    description: string;
    justification: string;
    location_ids: string[];
  }>;
  indicators: Array<{
    location_id: string;
    activity_id: string;
    name: string;
    unit: string;
    value_baseline: number | string;
    value_reference: number | string;
    observation_method: string;
    justification: string;
  }>;
}

function parseProject(formData: FormData): SubmittedProject {
  const serialized = requiredFormString(formData, "project_data");
  const value: unknown = JSON.parse(serialized);
  if (typeof value !== "object" || value === null) {
    throw new Error("Os dados do projeto são inválidos.");
  }

  const data = value as Partial<SubmittedProject>;
  if (
    typeof data.name !== "string" ||
    typeof data.proponent_id !== "string" ||
    typeof data.lifetime_start !== "string" ||
    typeof data.lifetime_end !== "string" ||
    typeof data.justification !== "string" ||
    !Array.isArray(data.project_proponents) ||
    !Array.isArray(data.project_sdgs) ||
    !Array.isArray(data.locations) ||
    !Array.isArray(data.activities) ||
    !Array.isArray(data.indicators)
  ) {
    throw new Error("Os dados enviados para o projeto estão incompletos.");
  }
  if (!Number.isFinite(Date.parse(data.lifetime_start)) || !Number.isFinite(Date.parse(data.lifetime_end))) {
    throw new Error("Informe datas válidas para a vigência do projeto.");
  }
  if (Date.parse(data.lifetime_end) < Date.parse(data.lifetime_start)) {
    throw new Error("A data de término deve ser posterior à data de início.");
  }

  return data as SubmittedProject;
}

function finiteNumber(value: number | string, field: string) {
  const number = Number(value);
  if (!Number.isFinite(number)) throw new Error(`O campo "${field}" deve ser numérico.`);
  return number;
}

async function performProjectCreation(formData: FormData): Promise<ProjectActionState> {
  const token = await requireAuthToken();
  const data = parseProject(formData);
  const proponentId = requireUuid(data.proponent_id, "organização");
  const sdgIds = data.project_sdgs.map((id) => requireUuid(id, "ODS"));

  const projectId = await createProject({
    proponentId,
    name: data.name.trim(),
    justification: data.justification.trim(),
    lifetimeStart: data.lifetime_start,
    lifetimeEnd: data.lifetime_end,
    sdgIds,
  }, token);
  requireUuid(projectId, "projeto criado");

  if (data.project_proponents.length) {
    await addProjectProponents(projectId, data.project_proponents.map((item) => ({
      proponentId: requireUuid(item.proponent_id, "organização relacionada"),
      role: item.role.trim(),
    })), token);
  }

  const locationIds = data.locations.length
    ? await createLocations(data.locations.map((location) => ({
      projectId,
      ecosystem: location.ecosystem.trim(),
      country: location.country.trim(),
      extent: finiteNumber(location.extent_ha, "extensão"),
      ...(location.position && typeof location.position === "object"
        ? { position: location.position }
        : {}),
    })), token)
    : [];
  if (locationIds.length !== data.locations.length) {
    throw new Error("A API não retornou todos os IDs das localizações criadas.");
  }
  const locationIdsByFormId = new Map(
    data.locations.map((location, index) => [location.id, locationIds[index]]),
  );

  const activityIds = data.activities.length
    ? await createActivities(data.activities.map((activity) => ({
      projectId,
      name: activity.name.trim(),
      description: activity.description.trim(),
      justification: activity.justification.trim(),
      locationIds: activity.location_ids.map((id) => {
        const locationId = locationIdsByFormId.get(id);
        if (!locationId) throw new Error("Uma atividade referencia uma localização inválida.");
        return locationId;
      }),
    })), token)
    : [];
  if (activityIds.length !== data.activities.length) {
    throw new Error("A API não retornou todos os IDs das atividades criadas.");
  }
  const activityIdsByFormId = new Map(
    data.activities.map((activity, index) => [activity.id, activityIds[index]]),
  );

  if (data.indicators.length) {
    await createIndicators(data.indicators.map((indicator) => {
      const activityId = activityIdsByFormId.get(indicator.activity_id);
      const locationId = locationIdsByFormId.get(indicator.location_id);
      if (!activityId || !locationId) {
        throw new Error("Um indicador referencia uma atividade ou localização inválida.");
      }
      return {
        activityId,
        locationId,
        name: indicator.name.trim(),
        unit: indicator.unit.trim(),
        valueBaseline: finiteNumber(indicator.value_baseline, "valor baseline"),
        valueReference: finiteNumber(indicator.value_reference, "valor de referência"),
        observationMethod: indicator.observation_method.trim(),
        justification: indicator.justification.trim(),
      };
    }), token);
  }

  revalidatePath("/projects");
  redirect("/projects?success=created");
}

export async function createProjectAction(
  _previousState: ProjectActionState,
  formData: FormData,
): Promise<ProjectActionState> {
  try {
    return await performProjectCreation(formData);
  } catch (error) {
    unstable_rethrow(error);
    return {
      error:
        error instanceof Error
          ? error.message
          : "Não foi possível cadastrar o projeto. Tente novamente.",
    };
  }
}

export async function deleteProjectAction(formData: FormData) {
  const token = await requireAuthToken();
  const id = requireUuid(requiredFormString(formData, "id"), "projeto");
  await deleteProject(id, token);
  revalidatePath("/projects");
  redirect("/projects?success=deleted");
}

export async function createPeriodAction(formData: FormData) {
  const token = await requireAuthToken();
  const projectId = requireUuid(requiredFormString(formData, "projectId"), "projeto");
  try {
    await createMonitoringPeriod(
      {
        projectId,
        startDate: requiredFormString(formData, "startDate"),
        endDate: requiredFormString(formData, "endDate"),
        yearT: Number(requiredFormString(formData, "yearT")),
      },
      token,
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Não foi possível criar o período";
    redirect(`/projects/${projectId}?error=${encodeURIComponent(message)}`);
  }
  revalidatePath(`/projects/${projectId}`);
  redirect(`/projects/${projectId}`);
}

export async function verifyPeriodAction(formData: FormData) {
  const token = await requireAuthToken();
  const id = requireUuid(requiredFormString(formData, "id"), "período");
  const projectId = requireUuid(requiredFormString(formData, "projectId"), "projeto");
  await verifyMonitoringPeriod(id, token);
  revalidatePath(`/projects/${projectId}`);
  redirect(`/projects/${projectId}`);
}

export async function calculateCreditsAction(formData: FormData) {
  const token = await requireAuthToken();
  const periodId = requireUuid(requiredFormString(formData, "periodId"), "período");
  const projectId = requireUuid(requiredFormString(formData, "projectId"), "projeto");

  const b = Number(requiredFormString(formData, "b"));
  const leakage = Number(requiredFormString(formData, "leakage"));

  if (!Number.isFinite(b) || !Number.isFinite(leakage) || leakage < 0 || leakage > 1) {
    redirect(
      `/projects/${projectId}?error=${encodeURIComponent("Informe valores válidos para B e Leakage (0 a 1)")}`,
    );
  }

  try {
    await calculateCredits(periodId, { b, leakage }, token);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Não foi possível calcular os créditos";
    redirect(`/projects/${projectId}?error=${encodeURIComponent(message)}`);
  }

  revalidatePath(`/projects/${projectId}`);
  redirect(`/projects/${projectId}`);
}

export async function transitionProjectAction(formData: FormData) {
  const token = await requireAuthToken();
  const id = requireUuid(requiredFormString(formData, "id"), "projeto");
  const to = requiredFormString(formData, "to");

  try {
    await transitionProject(id, to, token);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Não foi possível alterar o status";
    redirect(`/projects/${id}?error=${encodeURIComponent(message)}`);
  }

  revalidatePath("/projects");
  revalidatePath(`/projects/${id}`);
  redirect(`/projects/${id}?success=status`);
}