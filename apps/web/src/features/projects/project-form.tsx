"use client";

import { useActionState, useEffect, useState } from "react";
import { toast } from "sonner";
import { ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select } from "@/components/ui/select";
import { FormCard, FormFieldWrapper } from "@/components/form-card";
import type { ProjectActionState, ProjectFormAction } from "@/lib/types";
import { isValidGeoJSON } from "@/lib/geojson";
import { GeoJSONPreview } from "@/components/ui/leaflet/geojson-preview";
import { SdgIcon } from "./sdg-icon";
import { standardSdgs } from "./standard-sdgs";
import { validateProject, type ProjectValidationErrors } from "./project-schema";
import { IUCN_ECOSYSTEM_CODES } from "./iucn-codes";
import { formatEcosystemLabel } from "./location-label";

export interface ProjectProponentValue { id: string; proponent_id: string; role: string }
export interface ProjectLocationValue {
  id: string;
  ecosystem: string;
  ecosystemCode: string;
  extent_ha: number | string;
  country: string;
  position: unknown;
}
export interface ProjectActivityValue { id: string; name: string; description: string; justification: string; location_ids: string[] }
export interface ProjectIndicatorValue {
  id: string;
  location_id: string;
  activity_id: string;
  name: string;
  unit: string;
  component: string;
  direction: string;
  threshold: string;
  referenceSource: string;
  value_baseline: number | string;
  value_reference: number | string;
  observation_method: string;
  justification: string;
}
export interface ProjectFormData {
  name: string;
  proponent_id: string;
  lifetime_start: string | Date;
  lifetime_end: string | Date;
  justification: string;
  project_proponents: ProjectProponentValue[];
  project_sdgs: string[];
  locations: ProjectLocationValue[];
  activities: ProjectActivityValue[];
  indicators: ProjectIndicatorValue[];
}
export interface ProjectFormProps {
  data?: Partial<ProjectFormData>;
  proponents: Array<{ id: number | string; name: string }>;
  sdgs: Array<{
    id: number | string;
    number: number | string;
    name: string;
    iconUrl: string | null;
  }>;
  title?: string;
  description?: string;
  submitLabel?: string;
  action: ProjectFormAction;
  className?: string;
}

const emptyData: ProjectFormData = {
  name: "", proponent_id: "", lifetime_start: "", lifetime_end: "", justification: "",
  project_proponents: [], project_sdgs: [], locations: [], activities: [], indicators: [],
};
const uid = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
const Field = ({
  label,
  children,
  className = "",
  errors = [],
  helperText,
}: {
  label: string;
  children: React.ReactNode;
  className?: string;
  errors?: string[];
  helperText?: string;
}) => (
  <label className={`grid min-w-0 flex-1 gap-2 text-sm font-medium ${className}`}>
    {label}
    {children}
    {helperText && <span className="font-normal text-muted-foreground">{helperText}</span>}
    {errors.map((error, index) => (
      <span key={`${error}-${index}`} role="alert" className="font-normal text-destructive">
        {error}
      </span>
    ))}
  </label>
);
const toDateValue = (value: string | Date) => {
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};

export function ProjectForm({
  data = {},
  proponents,
  sdgs,
  title = "",
  description = "",
  submitLabel = "Cadastrar Projeto",
  action,
  className,
}: ProjectFormProps) {
  const [form, setForm] = useState<ProjectFormData>({
    ...emptyData,
    ...data,
    project_proponents: data.project_proponents ?? [],
    project_sdgs: data.project_sdgs ?? [],
    locations: data.locations ?? [],
    activities: data.activities ?? [],
    indicators: data.indicators ?? [],
  });
  const [notice, setNotice] = useState("");
  const [fieldErrors, setFieldErrors] = useState<ProjectValidationErrors>({});
  const [actionState, formAction, isPending] = useActionState(action, {
    error: null,
  } satisfies ProjectActionState);

  useEffect(() => {
    if (actionState.error) toast.error(actionState.error);
  }, [actionState]);

  const clearFieldErrors = (path: string) => {
    setFieldErrors((current) => {
      const next = { ...current };
      for (const field of Object.keys(next)) {
        if (field === path || field.startsWith(`${path}.`)) delete next[field];
      }
      return next;
    });
  };
  const errorsFor = (path: string) => fieldErrors[path] ?? [];
  const patch = <K extends keyof ProjectFormData>(key: K, value: ProjectFormData[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
    clearFieldErrors(key);
  };
  const updateAt = <K extends "project_proponents" | "locations" | "activities" | "indicators">(
    key: K, index: number, patchValue: Partial<ProjectFormData[K][number]>,
  ) => {
    setForm((current) => ({
      ...current,
      [key]: current[key].map((item, itemIndex) => itemIndex === index ? { ...item, ...patchValue } : item),
    }));
    Object.keys(patchValue).forEach((field) => clearFieldErrors(`${key}.${index}.${field}`));
  };
  const removeAt = <K extends "project_proponents" | "locations" | "activities" | "indicators">(key: K, index: number) => {
    setForm((current) => ({ ...current, [key]: current[key].filter((_, itemIndex) => itemIndex !== index) }));
    clearFieldErrors(key);
  };

  function addProponent() { patch("project_proponents", [...form.project_proponents, { id: uid(), proponent_id: "", role: "" }]); }
  function addLocation() { patch("locations", [...form.locations, { id: uid(), ecosystem: "", ecosystemCode: "", extent_ha: "", country: "", position: null }]); }
  function addActivity() { patch("activities", [...form.activities, { id: uid(), name: "", description: "", justification: "", location_ids: [] }]); }
  function addIndicator() {
    patch("indicators", [...form.indicators, {
      id: uid(), location_id: "", activity_id: "", name: "", unit: "", value_baseline: 0,
      value_reference: 0, observation_method: "", justification: "",
      component: "",
direction: "increases_with_condition",
threshold: "",
referenceSource: "",
    }]);
  }

  async function uploadLocation(event: React.ChangeEvent<HTMLInputElement>, index: number) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    try {
      const position: unknown = JSON.parse(await file.text());
      if (!isValidGeoJSON(position)) {
        throw new Error("Invalid GeoJSON");
      }
      updateAt("locations", index, { position });
      setNotice("Arquivo carregado com sucesso.");
    } catch {
      input.value = "";
      setFieldErrors((current) => ({
        ...current,
        [`locations.${index}.position`]: [
          "Insira um arquivo GeoJSON válido.",
        ],
      }));
    }
  }

  return (
    <FormCard title={title} description={description} className={className}>
      <form
        action={formAction}
        noValidate
        className="flex flex-col gap-5"
        onSubmit={(event) => {
          const errors = validateProject(form);
          setFieldErrors(errors);
          if (Object.keys(errors).length) {
            event.preventDefault();
            toast.error("Corrija os campos indicados no formulário.");
          }
        }}
      >
        <Field label="Nome do Projeto" errors={errorsFor("name")}><Input name="name" value={form.name} onChange={(event) => patch("name", event.target.value)}/></Field>
        <Field label="Organização responsável pelo projeto">
          <Select name="proponent_id" value={form.proponent_id} onChange={(event) => patch("proponent_id", event.target.value)}>
            <option value="" disabled>Selecione uma organização</option>{proponents.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
          {errorsFor("proponent_id").map((error) => <span key={error} role="alert" className="font-normal text-destructive">{error}</span>)}
        </Field>
        <FormFieldWrapper title="Outras Organizações" items={form.project_proponents} itemTitlePrefix="Organização" addLabel="+ Adicionar Organização" onAdd={addProponent} onRemove={(index) => removeAt("project_proponents", index)}>
          {(index) => <div className="grid w-full gap-3 md:grid-cols-2">
            <Field label="Organização" errors={errorsFor(`project_proponents.${index}.proponent_id`)}><Select value={form.project_proponents[index].proponent_id} onChange={(event) => updateAt("project_proponents", index, { proponent_id: event.target.value })}><option value="">Selecione</option>{proponents.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>
            <Field label="Função/Papel no Projeto" errors={errorsFor(`project_proponents.${index}.role`)}><Input value={form.project_proponents[index].role} onChange={(event) => updateAt("project_proponents", index, { role: event.target.value })} placeholder="Ex.: Financiador, consultor" minLength={5}/></Field>
          </div>}
        </FormFieldWrapper>
        <fieldset className="space-y-3">
          <legend className="text-sm font-medium">Objetivos de Desenvolvimento Sustentável (ODS)</legend>
          <p className="text-sm text-muted-foreground">Clique sobre um ODS para vinculá-lo ao projeto.</p>
          <div className="flex flex-wrap gap-3">
            {standardSdgs.map((standard) => {
              const serverSdg = sdgs.find((sdg) => Number(sdg.number) === standard.number);
              const id = serverSdg ? String(serverSdg.id) : `sdg-${standard.number}`;
              const selected = form.project_sdgs.includes(id);
              return (
                <label
                  key={id}
                  className={`w-20 sm:w-24 flex-1 min-w-[5rem] max-w-28 cursor-pointer rounded border p-1 text-center text-xs ${selected ? "border-foreground ring-2 ring-ring" : "opacity-60 hover:opacity-100"}`}
                >
                  <input
                    className="sr-only"
                    type="checkbox"
                    name="project_sdgs"
                    value={id}
                    checked={selected}
                    onChange={() =>
                      patch(
                        "project_sdgs",
                        selected
                          ? form.project_sdgs.filter((item) => item !== id)
                          : [...form.project_sdgs, id],
                      )
                    }
                  />
                  <SdgIcon
                    iconUrl={serverSdg?.iconUrl ?? standard.iconUrl}
                    number={standard.number}
                    name={serverSdg?.name ?? standard.name}
                    className="mb-1 w-full"
                  />
                  ODS {standard.number}: {standard.name}
                </label>
              );
            })}
          </div>
        </fieldset>
        <fieldset className="space-y-3">
          <legend className="text-sm font-medium">Vigência do Projeto</legend>
          <div className="flex flex-wrap items-end gap-3">
            <Field label="Início" errors={errorsFor("lifetime_start")}><Input type="date" name="lifetime_start" value={toDateValue(form.lifetime_start)} onChange={(event) => patch("lifetime_start", event.target.value)}/></Field>
            <Field label="Término" errors={errorsFor("lifetime_end")}><Input type="date" name="lifetime_end" min={toDateValue(form.lifetime_start)} value={toDateValue(form.lifetime_end)} onChange={(event) => patch("lifetime_end", event.target.value)}/></Field>
          </div>
        </fieldset>
        <Field label="Justificativa" errors={errorsFor("justification")}><Textarea name="justification" value={form.justification} onChange={(event) => patch("justification", event.target.value)} minLength={10} placeholder="Descreva a justificativa do projeto..."/></Field>
        <FormFieldWrapper title="Localizações do Projeto" items={form.locations} itemTitlePrefix="Local" addLabel="+ Novo Local" onAdd={addLocation} onRemove={(index) => removeAt("locations", index)}>
          {(index) => {
            const location = form.locations[index];
            return <div className="grid w-full gap-3 md:grid-cols-2">
              <Field label="Nome do Local" errors={errorsFor(`locations.${index}.ecosystem`)}>
                <Input value={location.ecosystem} onChange={(event) => updateAt("locations", index, { ecosystem: event.target.value })} placeholder="Ex.: Floresta ombrófila" />
              </Field>
              <Field label="Código IUCN" errors={errorsFor(`locations.${index}.ecosystemCode`)}>
                <Select
                  value={location.ecosystemCode}
                  onChange={(event) =>
                  updateAt("locations", index, { ecosystemCode: event.target.value })
                  }
                  
                >
                <option value="">Selecione</option>
                {IUCN_ECOSYSTEM_CODES.map((code) => (
                <option key={code} value={code}>
                 {code}
                </option>
                ))}
                </Select>
              </Field>
              <Field label="País" errors={errorsFor(`locations.${index}.country`)}><Input value={location.country} onChange={(event) => updateAt("locations", index, { country: event.target.value })} placeholder="Ex.: Brasil" minLength={2}/></Field>
              <Field label="Extensão (hectares)" errors={errorsFor(`locations.${index}.extent_ha`)}><Input type="number" step="0.01" min="0.01" value={location.extent_ha} onChange={(event) => updateAt("locations", index, { extent_ha: event.target.value })}/></Field>
              <Field label="Posição / Coordenadas" helperText="Opcional. Envie um arquivo GeoJSON." errors={errorsFor(`locations.${index}.position`)}><Input type="file" accept=".json,.geojson,application/geo+json,application/json" onChange={(event) => void uploadLocation(event, index)} className="h-auto p-1 text-xs file:mr-3 file:h-8 file:rounded file:border-0 file:bg-muted file:px-3" /></Field>
              {location.position != null && (
                <div className="md:col-span-2">
                  <GeoJSONPreview data={location.position} className="h-96" />
                </div>
              )}
            </div>;
          }}
        </FormFieldWrapper>
        <FormFieldWrapper title="Atividades do Projeto" items={form.activities} itemTitlePrefix="Atividade" addLabel="+ Nova Atividade" onAdd={addActivity} onRemove={(index) => removeAt("activities", index)}>
          {(index) => {
            const activity = form.activities[index];
            const selectedLocationLabels = form.locations
              .filter((location) => activity.location_ids.includes(location.id))
              .map((location) => formatEcosystemLabel(location, "Local sem nome"));
            return <div className="grid w-full gap-3 md:grid-cols-2">
              <Field label="Nome" errors={errorsFor(`activities.${index}.name`)}><Input value={activity.name} onChange={(event) => updateAt("activities", index, { name: event.target.value })} placeholder="Ex.: Remoção de resíduos sólidos" minLength={2}/></Field>
              <Field label="Descrição" errors={errorsFor(`activities.${index}.description`)}><Textarea value={activity.description} onChange={(event) => updateAt("activities", index, { description: event.target.value })} minLength={5}/></Field>
              <Field label="Justificativa" errors={errorsFor(`activities.${index}.justification`)}><Textarea value={activity.justification} onChange={(event) => updateAt("activities", index, { justification: event.target.value })} minLength={5}/></Field>
              <fieldset className="grid min-w-0 gap-1.5"><legend className="text-sm font-medium">Locais vinculados à atividade</legend>
                {form.locations.length === 0 ? <p className="text-sm text-muted-foreground">Adicione uma localização primeiro.</p> : (
                  <details className="relative min-w-0">
                    <summary className="flex h-10 w-full cursor-pointer list-none items-center justify-between gap-2 rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground shadow-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background [&::-webkit-details-marker]:hidden">
                      <span className={`truncate ${selectedLocationLabels.length ? "" : "text-muted-foreground"}`}>
                        {selectedLocationLabels.length ? selectedLocationLabels.join(", ") : "Selecione"}
                      </span>
                      <ChevronDown className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                    </summary>
                    <div className="absolute z-50 mt-1 max-h-80 w-full overflow-y-auto rounded-md border border-border bg-popover p-1 text-popover-foreground shadow-md">
                      {form.locations.map((location) => (
                        <label key={location.id} className="flex cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-sm outline-none hover:bg-accent hover:text-accent-foreground">
                          <input
                            type="checkbox"
                            checked={activity.location_ids.includes(location.id)}
                            onChange={(event) => updateAt("activities", index, {
                              location_ids: event.target.checked
                                ? [...activity.location_ids, location.id]
                                : activity.location_ids.filter((id) => id !== location.id),
                            })}
                          />
                          {formatEcosystemLabel(location, "Local sem nome")}
                        </label>
                      ))}
                    </div>
                  </details>
                )}
                {errorsFor(`activities.${index}.location_ids`).map((error) => <p key={error} role="alert" className="text-sm text-destructive">{error}</p>)}
              </fieldset>
            </div>;
          }}
        </FormFieldWrapper>
        <FormFieldWrapper title="Indicadores do Projeto" items={form.indicators} itemTitlePrefix="Indicador" addLabel="+ Novo Indicador" onAdd={addIndicator} onRemove={(index) => removeAt("indicators", index)}>
          {(index) => {
            const indicator = form.indicators[index];
            return <div className="grid w-full gap-3 md:grid-cols-2">
              <Field label="Nome do Indicador" errors={errorsFor(`indicators.${index}.name`)}><Input value={indicator.name} onChange={(event) => updateAt("indicators", index, { name: event.target.value })} placeholder="Ex.: Número de árvores plantadas" minLength={2}/></Field>
              <Field label="Unidade" errors={errorsFor(`indicators.${index}.unit`)}><Input value={indicator.unit} onChange={(event) => updateAt("indicators", index, { unit: event.target.value })} placeholder="Ex.: ha, unidades, %"/></Field>
              <Field label="Componente" errors={errorsFor(`indicators.${index}.component`)}>
  <Select
    value={indicator.component}
    onChange={(event) =>
      updateAt("indicators", index, { component: event.target.value })
    }
    
  >
    <option value="">Selecione</option>
    <option value="composition">Composição</option>
    <option value="structure">Estrutura</option>
  </Select>
</Field>

<Field label="Direção" errors={errorsFor(`indicators.${index}.direction`)}>
  <Select
    value={indicator.direction}
    onChange={(event) =>
      updateAt("indicators", index, { direction: event.target.value })
    }
    
  >
    <option value="increases_with_condition">Sobe com a melhora</option>
    <option value="decreases_with_condition">Cai com a melhora</option>
  </Select>
</Field>

{indicator.direction === "decreases_with_condition" ? (
  <Field label="Limiar" errors={errorsFor(`indicators.${index}.threshold`)}>
    <Input
      type="number"
      step="any"
      value={indicator.threshold}
      onChange={(event) =>
        updateAt("indicators", index, { threshold: event.target.value })
      }
      
    />
  </Field>
) : null}

<Field label="Fonte da referência" errors={errorsFor(`indicators.${index}.referenceSource`)}>
  <Input
    value={indicator.referenceSource}
    onChange={(event) =>
      updateAt("indicators", index, { referenceSource: event.target.value })
    }
  />
</Field>
              <Field label="Local do indicador" errors={errorsFor(`indicators.${index}.location_id`)}><Select value={indicator.location_id} onChange={(event) => updateAt("indicators", index, { location_id: event.target.value })}><option value="">Selecione</option>{form.locations.map((location) => <option key={location.id} value={location.id}>{formatEcosystemLabel(location, "Local sem nome")}</option>)}</Select></Field>
              <Field label="Atividade vinculada" errors={errorsFor(`indicators.${index}.activity_id`)}><Select value={indicator.activity_id} onChange={(event) => updateAt("indicators", index, { activity_id: event.target.value })}><option value="">Selecione</option>{form.activities.map((activity) => <option key={activity.id} value={activity.id}>{activity.name || "Atividade sem nome"}</option>)}</Select></Field>
              <Field label="Valor baseline" errors={errorsFor(`indicators.${index}.value_baseline`)}><Input type="number" step="any" value={indicator.value_baseline} onChange={(event) => updateAt("indicators", index, { value_baseline: event.target.value })} /></Field>
              <Field label="Valor de referência (meta)" errors={errorsFor(`indicators.${index}.value_reference`)}><Input type="number" step="any" value={indicator.value_reference} onChange={(event) => updateAt("indicators", index, { value_reference: event.target.value })} /></Field>
              <Field label="Método de observação" errors={errorsFor(`indicators.${index}.observation_method`)}><Textarea value={indicator.observation_method} onChange={(event) => updateAt("indicators", index, { observation_method: event.target.value })} minLength={10}/></Field>
              <Field label="Justificativa" errors={errorsFor(`indicators.${index}.justification`)}><Textarea value={indicator.justification} onChange={(event) => updateAt("indicators", index, { justification: event.target.value })} minLength={10}/></Field>
            </div>;
          }}
        </FormFieldWrapper>
        <input type="hidden" name="project_data" value={JSON.stringify(form)} />
        {notice && <p role="status" className="text-sm text-muted-foreground">{notice}</p>}
        <Button type="submit" disabled={isPending}>{isPending ? "Salvando..." : submitLabel}</Button>
      </form>
    </FormCard>
  );
}
 