import "server-only";

import { cookies } from "next/headers";
import { redirect, unstable_rethrow } from "next/navigation";
import type { MonitoringPeriod, ProjectCreditData } from "@/lib/types";

const apiBaseUrl = (
  process.env.ARTHEMIS_API_URL ??
  process.env.API_URL ??
  "http://localhost:3000/api"
).replace(/\/+$/, "");

export function getSession(token: string) {
  return request<{ role: "admin" | "manager" | "visitor" }>("auth/validate", token, {
    method: "POST",
  });
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export const authCookieName = "arthemis_token";

export async function getAuthToken() {
  return (await cookies()).get(authCookieName)?.value;
}

export async function requireAuthToken() {
  const token = await getAuthToken();
  if (!token) throw new ApiError("Sua sessão expirou. Entre novamente.", 401);
  return token;
}

export function getCurrentTimestamp() {
  return Date.now();
}

export function requiredFormString(formData: FormData, key: string) {
  const value = formData.get(key);
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`O campo "${key}" é obrigatório.`);
  }
  return value.trim();
}

export function optionalFormString(formData: FormData, key: string) {
  const value = formData.get(key);
  if (typeof value !== "string" || !value.trim()) {
    return undefined;
  }
  return value.trim();
}

export function requireUuid(value: string, field: string) {
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      value,
    )
  ) {
    throw new Error(`O identificador de ${field} é inválido.`);
  }
  return value;
}

export function formatDate(value: string | Date | null | undefined) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : date.toLocaleDateString("pt-BR", { timeZone: "UTC" });
}

export interface LoginResponse {
  token: string;
}

export interface Organization {
  id: string;
  name: string;
  email: string;
  projects?: Project[];
}

export type UserRole = "admin" | "manager" | "visitor";

export interface User {
  id: string;
  proponentId: string | null;
  username: string;
  email: string;
  role: UserRole;
  proponent?: Organization | null;
}

export interface Sdg {
  id: string;
  name: string;
  number: number;
  iconUrl: string | null;
}

export interface Location {
  id: string;
  projectId: string;
  ecosystem: string | null;
  ecosystemCode?: string | null;
  extent: number | null;
  country: string | null;
  position: unknown;
}

export interface Indicator {
  id: string;
  activityId: string;
  locationId: string | null;
  name: string;
  unit: string | null;
  valueBaseline: number | null;
  valueReference: number | null;
  observationMethod: string | null;
  justification: string | null;
  component?: "composition" | "structure" | null;
  direction?: "increases_with_condition" | "decreases_with_condition" | null;
}

export interface Observation {
  id: string;
  indicatorId: string;
  value: number;
  date: string;
  position: unknown | null;
  indicator?: Pick<Indicator, "id" | "name" | "unit">;
}

export interface Activity {
  id: string;
  projectId: string;
  name: string;
  description: string | null;
  justification: string | null;
  indicators: Indicator[];
  activityLocations: Array<{ location: Location }>;
}

export interface Project {
  id: string;
  proponentId: string;
  name: string;
  lifetimeStart: string | null;
  lifetimeEnd: string | null;
  justification: string | null;
  proponent?: Organization;
  locations: Location[];
  activities: Activity[];
  projectProponents: Array<{
    id: string;
    projectId: string;
    proponentId: string;
    role: string;
  }>;
  projectSdgs: Array<{ sdg: Sdg }>;
}

export interface ProjectSummary {
  id: string;
  name: string;
  lifetimeStart: string | null;
  lifetimeEnd: string | null;
  locations: Array<{ ecosystem: string | null; ecosystemCode?: string | null }>;
}

export interface CreateOrganizationInput {
  name?: string;
  email?: string;
}

export interface CreateUserInput {
  proponentId: string;
  username: string;
  email: string;
  password?: string;
  role?: UserRole;
}

export interface CreateProjectInput {
  proponentId: string;
  name?: string;
  lifetimeStart?: string;
  lifetimeEnd?: string;
  justification?: string;
  sdgIds?: string[];
}

export interface CreateLocationInput {
  projectId: string;
  ecosystem?: string;
  ecosystemCode?: string;
  extent?: number;
  country?: string;
  position?: unknown;
}

export interface CreateActivityInput {
  projectId: string;
  name?: string;
  description?: string;
  justification?: string;
  locationIds?: string[];
}

export interface CreateIndicatorInput {
  activityId: string;
  locationId?: string;
  name?: string;
  component?: string;
  direction?: string;
  threshold?: number;
  referenceSource?: string;
  unit?: string;
  valueBaseline?: number;
  valueReference?: number;
  observationMethod?: string;
  justification?: string;
}

export interface CreateObservationInput {
  indicatorId?: string;
  periodId?: string;
  value?: number;
  date?: string;
  position?: unknown;
}

export interface CreateSdgInput {
  number: number;
  name: string;
  iconUrl?: string;
}

async function request<T>(
  path: string,
  token?: string,
  init: RequestInit = {},
): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("Accept", "application/json");
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  if (token) headers.set("Authorization", `Bearer ${token}`);

  const response = await fetch(`${apiBaseUrl}/${path.replace(/^\/+/, "")}`, {
    ...init,
    headers,
    cache: "no-store",
  });

  if (!response.ok) {
    if (response.status === 401 && token) {
      redirect("/login?error=session");
    }

    const body = await response.text();
    let message = body || `A API respondeu com status ${response.status}.`;

    try {
      const payload: unknown = JSON.parse(body);
      if (
        typeof payload === "object" &&
        payload !== null &&
        "message" in payload
      ) {
        const apiMessage = payload.message;
        message = Array.isArray(apiMessage)
          ? apiMessage.join(" ")
          : String(apiMessage);
      }
    } catch {
      // Error responses can be plain text.
    }

    throw new ApiError(message, response.status);
  }

  const body = await response.text();
  if (!body) return undefined as T;
  const contentType = response.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    return JSON.parse(body) as T;
  }
  try {
    return JSON.parse(body) as T;
  } catch {
    return body as T;
  }
}

export function jsonBody(value: unknown) {
  return JSON.stringify(value);
}

async function listAllPages<T>(
  path: string,
  token: string,
  limit = 100,
  offset = 0,
  filters?: URLSearchParams,
): Promise<T[]> {
  const pageSize = Math.min(limit, 100);
  if (!Number.isInteger(pageSize) || pageSize < 1) {
    throw new RangeError("O limite da página deve estar entre 1 e 100.");
  }

  let pageOffset = offset;
  const items: T[] = [];

  while (true) {
    const params = new URLSearchParams(filters);
    params.set("limit", String(pageSize));
    params.set("offset", String(pageOffset));
    const page = await request<T[]>(`${path}?${params.toString()}`, token);
    items.push(...page);
    if (page.length < pageSize) return items;
    pageOffset += page.length;
  }
}

export function apiRequest<T>(
  path: string,
  token: string,
  init: RequestInit = {},
): Promise<T> {
  return request<T>(path, token, init);
}

export function loginAuthUser(input: {
  email: string;
  password: string;
}): Promise<LoginResponse> {
  return request<LoginResponse>("auth/login", undefined, {
    method: "POST",
    body: jsonBody(input),
  });
}

export function registerAuthUser(input: {
  username: string;
  password: string;
}): Promise<{ id: string; username: string; role: UserRole }> {
  return request("auth/register", undefined, {
    method: "POST",
    body: jsonBody(input),
  });
}

export function listOrganizations(token: string, limit = 100, offset = 0) {
  return listAllPages<Organization>("organizations", token, limit, offset);
}

export function createOrganization(
  input: CreateOrganizationInput,
  token: string,
) {
  return request<Organization>("organizations/create", token, {
    method: "POST",
    body: jsonBody(input),
  });
}

export function updateOrganization(
  id: string,
  input: Partial<CreateOrganizationInput>,
  token: string,
) {
  return request<Organization>(
    `organizations/update/${encodeURIComponent(id)}`,
    token,
    {
      method: "PATCH",
      body: jsonBody(input),
    },
  );
}

export function deleteOrganization(id: string, token: string) {
  return request<boolean>(
    `organizations/delete/${encodeURIComponent(id)}`,
    token,
    {
      method: "DELETE",
    },
  );
}

export function listUsers(token: string, limit = 100, offset = 0) {
  return listAllPages<User>("user", token, limit, offset);
}

export function createUser(input: CreateUserInput, token: string) {
  return request<User>("user/create", token, {
    method: "POST",
    body: jsonBody(input),
  });
}

export function updateUser(
  id: string,
  input: Partial<CreateUserInput>,
  token: string,
) {
  return request<User>(`user/update/${encodeURIComponent(id)}`, token, {
    method: "PATCH",
    body: jsonBody(input),
  });
}

export function deleteUser(id: string, token: string) {
  return request<boolean>(`user/delete/${encodeURIComponent(id)}`, token, {
    method: "DELETE",
  });
}

export function listSdgs(token: string, limit = 100, offset = 0) {
  return listAllPages<Sdg>("sdg", token, limit, offset);
}

export function createSdg(input: CreateSdgInput, token: string) {
  return request<Sdg>("sdg/create", token, {
    method: "POST",
    body: jsonBody(input),
  });
}

export function getSdg(id: string, token: string) {
  return request<Sdg>(`sdg/${encodeURIComponent(id)}`, token);
}

export function updateSdg(
  id: string,
  input: Partial<CreateSdgInput>,
  token: string,
) {
  return request<Sdg>(`sdg/${encodeURIComponent(id)}`, token, {
    method: "PATCH",
    body: jsonBody(input),
  });
}

export function deleteSdg(id: string, token: string) {
  return request<boolean>(`sdg/${encodeURIComponent(id)}`, token, {
    method: "DELETE",
  });
}

export function listProjects(token: string, limit = 100, offset = 0) {
  return listAllPages<ProjectSummary>("project", token, limit, offset);
}

export function getProject(id: string, token: string) {
  return request<Project>(`project/${encodeURIComponent(id)}`, token);
}

export function createProject(input: CreateProjectInput, token: string) {
  return request<string>("project/create", token, {
    method: "POST",
    body: jsonBody(input),
  });
}

export function updateProject(
  id: string,
  input: Partial<CreateProjectInput>,
  token: string,
) {
  return request<Project>(`project/update/${encodeURIComponent(id)}`, token, {
    method: "PUT",
    body: jsonBody(input),
  });
}

export function deleteProject(id: string, token: string) {
  return request<boolean>(`project/delete/${encodeURIComponent(id)}`, token, {
    method: "DELETE",
  });
}

export function transitionProject(id: string, to: string, token: string) {
  return request(`project/${encodeURIComponent(id)}/transition`, token, {
    method: "POST",
    body: JSON.stringify({ to }),
  });
}

export function addProjectProponents(
  projectId: string,
  proponents: Array<{ proponentId: string; role: string }>,
  token: string,
) {
  return request<boolean>(
    `project/${encodeURIComponent(projectId)}/add_proponent`,
    token,
    {
      method: "POST",
      body: jsonBody(proponents),
    },
  );
}

export function removeProjectProponent(
  projectId: string,
  proponentId: string,
  token: string,
) {
  return request<boolean>(
    `project/${encodeURIComponent(projectId)}/remove_proponent/${encodeURIComponent(proponentId)}`,
    token,
    { method: "DELETE" },
  );
}

export function createLocations(input: CreateLocationInput[], token: string) {
  return request<string[]>("location/create", token, {
    method: "POST",
    body: jsonBody(input),
  });
}

export function getLocation(id: string, token: string) {
  return request<Location>(`location/${encodeURIComponent(id)}`, token);
}

export function updateLocation(
  id: string,
  input: Partial<CreateLocationInput>,
  token: string,
) {
  return request<Location>(`location/update/${encodeURIComponent(id)}`, token, {
    method: "PUT",
    body: jsonBody(input),
  });
}

export function deleteLocation(id: string, token: string) {
  return request<boolean>(`location/delete/${encodeURIComponent(id)}`, token, {
    method: "DELETE",
  });
}

export function createActivities(input: CreateActivityInput[], token: string) {
  return request<string[]>("activity/create", token, {
    method: "POST",
    body: jsonBody(input),
  });
}

export function getActivity(id: string, token: string) {
  return request<Activity>(`activity/${encodeURIComponent(id)}`, token);
}

export function updateActivity(
  id: string,
  input: Partial<CreateActivityInput>,
  token: string,
) {
  return request<Activity>(`activity/update/${encodeURIComponent(id)}`, token, {
    method: "PUT",
    body: jsonBody(input),
  });
}

export function deleteActivity(id: string, token: string) {
  return request<boolean>(`activity/delete/${encodeURIComponent(id)}`, token, {
    method: "DELETE",
  });
}

export function listIndicators(token: string, limit = 100, offset = 0) {
  return listAllPages<Indicator>("indicator", token, limit, offset);
}

export function listObservations(
  token: string,
  limit = 100,
  offset = 0,
  projectId?: string,
) {
  const filters = new URLSearchParams();
  if (projectId) filters.set("projectId", projectId);
  return listAllPages<Observation>(
    "observation",
    token,
    limit,
    offset,
    filters,
  );
}

export function listProjectObservations(token: string, projectId: string) {
  return listObservations(token, 100, 0, projectId);
}

export function createObservations(
  input: CreateObservationInput[],
  token: string,
) {
  return request<string[]>("observation/create", token, {
    method: "POST",
    body: jsonBody(input),
  });
}

export function updateObservation(
  id: string,
  input: Partial<CreateObservationInput>,
  token: string,
) {
  return request<Observation>(
    `observation/update/${encodeURIComponent(id)}`,
    token,
    {
      method: "PATCH",
      body: jsonBody(input),
    },
  );
}

export function deleteObservation(id: string, token: string) {
  return request<boolean>(
    `observation/delete/${encodeURIComponent(id)}`,
    token,
    {
      method: "DELETE",
    },
  );
}

export function createIndicators(input: CreateIndicatorInput[], token: string) {
  return request<string[]>("indicator/create", token, {
    method: "POST",
    body: jsonBody(input),
  });
}

export function getIndicator(id: string, token: string) {
  return request<Indicator>(`indicator/${encodeURIComponent(id)}`, token);
}

export function updateIndicator(
  id: string,
  input: Partial<CreateIndicatorInput>,
  token: string,
) {
  return request<Indicator>(
    `indicator/update/${encodeURIComponent(id)}`,
    token,
    {
      method: "PUT",
      body: jsonBody(input),
    },
  );
}

export function deleteIndicator(id: string, token: string) {
  return request<boolean>(`indicator/delete/${encodeURIComponent(id)}`, token, {
    method: "DELETE",
  });
}

export function listMonitoringPeriods(projectId: string, token: string) {
  return request<MonitoringPeriod[]>(
    `monitoring-period?projectId=${encodeURIComponent(projectId)}`,
    token,
  );
}

export async function listProjectsCreditData(
  projects: Pick<ProjectSummary, "id" | "name">[],
  token: string,
): Promise<ProjectCreditData[]> {
  const results = await Promise.allSettled(
    projects.map(async (project) => {
      const periods = await listMonitoringPeriods(project.id, token);
      return {
        projectId: project.id,
        projectName: project.name,
        periods: [...periods].sort(
          (a, b) => Date.parse(a.startDate) - Date.parse(b.startDate),
        ),
        error: null,
      };
    }),
  );

  return results.map((result, index) => {
    const project = projects[index];
    if (result.status === "fulfilled") {
      return result.value;
    }

    unstable_rethrow(result.reason);

    const message =
      result.reason instanceof Error && result.reason.message
        ? result.reason.message
        : "Não foi possível carregar os períodos e créditos deste projeto.";

    return {
      projectId: project.id,
      projectName: project.name,
      periods: [],
      error: message,
    };
  });
}

export function createMonitoringPeriod(
  input: { projectId: string; startDate: string; endDate: string; yearT: number },
  token: string,
) {
  return request("monitoring-period/create", token, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function verifyMonitoringPeriod(id: string, token: string) {
  return request(`monitoring-period/${encodeURIComponent(id)}/verify`, token, {
    method: "POST",
  });
}

export function calculateCredits(
  periodId: string,
  input: { b: number; leakage: number },
  token: string,
) {
  return request(`credits/calculate/${encodeURIComponent(periodId)}`, token, {
    method: "POST",
    body: JSON.stringify(input),
  });
}