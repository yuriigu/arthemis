"use client";

import { useMemo, useState } from "react";
import { Input } from "@/components/ui/input";
import RecordActions from "@/components/record-actions";
import { ObservationForm } from "./observation-form";
import type { FormAction, MonitoringPeriod } from "@/lib/types";
import styles from "./observation-list.module.css";

interface ObservationRecord {
  id: string;
  indicatorId: string;
  value: number;
  date: string;
  position: unknown | null;
  indicator?: { id: string; name: string; unit: string | null };
  period?: {  id: string;  startDate: string;  endDate: string;  verified: boolean;} | null;
}

interface ObservationIndicator {
  id: string;
  name: string;
  unit: string | null;
  projectName?: string;
}

export function ObservationList({
  observations,
  indicators,
  periods,
  createAction,
  updateAction,
  deleteAction,
}: {
  observations: ObservationRecord[];
  indicators: ObservationIndicator[];
  periods: MonitoringPeriod[];
  createAction?: FormAction;
  updateAction?: FormAction;
  deleteAction?: FormAction;
}) {
  const [query, setQuery] = useState("");
  const canEdit = Boolean(updateAction || deleteAction);
  const indicatorById = useMemo(
    () => new Map(indicators.map((indicator) => [indicator.id, indicator])),
    [indicators],
  );
  const filtered = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase("pt-BR");
    return observations.filter((item) =>
      [
        item.id,
        item.indicator?.name ?? item.indicatorId,
        indicatorById.get(item.indicatorId)?.projectName ?? "",
        item.value,
        item.date,
        JSON.stringify(item.position ?? ""),
      ].some((value) => String(value).toLocaleLowerCase("pt-BR").includes(needle)),
    );
  }, [indicatorById, observations, query]);
  const formIndicators = indicators.map(({ id, name, projectName }) => ({ id, name, projectName }));

  return (
    <div className={styles.observationList}>
      {createAction && (
        <section className={styles.createPanel}>
          {indicators.length ? (
            <ObservationForm
              indicators={formIndicators}
              periods={periods}
              action={createAction}
              className="border-0 p-0 shadow-none"
            />
          ) : (
            <p className="text-sm text-muted-foreground">Cadastre um indicador antes de registrar observações.</p>
          )}
        </section>
      )}

      <section className={styles.listSection}>
        <div className={styles.filterRow}>
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className="min-w-64 flex-1"
            placeholder="Buscar por indicador, valor, data ou posição..."
            aria-label="Buscar observações"
          />
          <span className={styles.resultCount}>
            {filtered.length} de {observations.length} registro(s)
          </span>
        </div>
        {!filtered.length ? (
          <p className={styles.emptyState}>
            {observations.length
              ? "Nenhuma observação encontrada para a busca."
              : "Nenhuma observação cadastrada."}
          </p>
        ) : (
          <div className={styles.recordList}>
            {filtered.map((observation) => {
              const formId = `observation-${observation.id}`;
              const projectName = indicatorById.get(observation.indicatorId)?.projectName;
              return (
                <article key={observation.id} className={styles.recordCard}>
                  <header className={styles.recordHeader}>
                    <div>
                      <h3 className="font-semibold">
                        {observation.indicator?.name ?? `Indicador ${observation.indicatorId}`}
                      </h3>
                      {projectName && <p className={styles.recordMeta}>Projeto: {projectName}</p>}
                      <p className={styles.recordMeta}>
                        {observation.value}
                        {observation.indicator?.unit ? ` ${observation.indicator.unit}` : ""}
                        {" · "}
                        {new Date(`${observation.date.slice(0, 10)}T00:00:00`).toLocaleDateString("pt-BR")}
                        {" · "}
                        {observation.period ? `${observation.period.startDate.slice(0, 10)} a ${observation.period.endDate.slice(0, 10)}` : "Sem período"}
                      </p>
                    </div>
                    {canEdit && (
                      <RecordActions
                        updateFormId={formId}
                        deleteId={observation.id}
                        updateAction={updateAction}
                        deleteAction={deleteAction}
                      />
                    )}
                  </header>
                  {canEdit && (
                    <ObservationForm
                      formId={formId}
                      recordId={observation.id}
                      indicators={formIndicators}
                      data={{
                        indicator_id: observation.indicatorId,
                        period_id: observation.period?.id ?? "",
                        value: observation.value,
                        date: observation.date,
                        position: observation.position,
                      }}
                      periods={periods}
                      action={updateAction}
                      submitLabel="Salvar alterações"
                      className="border-0 p-0 shadow-none"
                    />
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
