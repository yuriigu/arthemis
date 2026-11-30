"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import {
  ApiError,
  createOrganization,
  deleteOrganization,
  optionalFormString,
  requireAuthToken,
  requiredFormString,
  requireUuid,
  updateOrganization,
} from "@/lib/api/server";

function handleOrganizationError(error: unknown): never {
  if (error instanceof ApiError && error.status === 403) {
    redirect("/organizations?error=forbidden");
  }
  throw error;
}

export async function createOrganizationAction(formData: FormData) {
  const token = await requireAuthToken();
  try {
    await createOrganization({
      name: optionalFormString(formData, "name"),
      email: optionalFormString(formData, "email"),
    }, token);
  } catch (error) {
    handleOrganizationError(error);
  }
  revalidatePath("/organizations");
  redirect("/organizations?success=created");
}

export async function updateOrganizationAction(formData: FormData) {
  const token = await requireAuthToken();
  const id = requireUuid(requiredFormString(formData, "id"), "organização");
  try {
    await updateOrganization(id, {
      name: optionalFormString(formData, "name"),
      email: optionalFormString(formData, "email"),
    }, token);
  } catch (error) {
    handleOrganizationError(error);
  }
  revalidatePath("/organizations");
  redirect("/organizations?success=updated");
}

export async function deleteOrganizationAction(formData: FormData) {
  const token = await requireAuthToken();
  const id = requireUuid(requiredFormString(formData, "id"), "organização");
  try {
    await deleteOrganization(id, token);
  } catch (error) {
    if (error instanceof ApiError && error.status === 409) {
      redirect("/organizations?error=referenced");
    }
    handleOrganizationError(error);
  }
  revalidatePath("/organizations");
  redirect("/organizations?success=deleted");
}
