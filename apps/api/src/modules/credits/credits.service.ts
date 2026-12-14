import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Direction, IndicatorComponent } from '@arthemis/database';
import { PrismaService } from '../../prisma/prisma.service';

/**
 * Modo de arredondamento.
 * - 'floor': regra normativa do Nature Framework (seção 7.4.1) — trunca para baixo.
 * - 'round': arredondamento para o mais próximo (usado nos exemplos do PDF).
 *
 * Configurável por constante (7.4.1), por `setRoundingMode` ou por parâmetro nas funções.
 */
export let ROUNDING_MODE: 'floor' | 'round' = 'floor';

export function setRoundingMode(mode: 'floor' | 'round'): void {
  ROUNDING_MODE = mode;
}

/** Arredonda `value` para `decimals` casas conforme o modo configurado (7.4.1). */
export function round(
  value: number,
  decimals: number,
  mode: 'floor' | 'round' = ROUNDING_MODE,
): number {
  const factor = Math.pow(10, decimals);
  if (mode === 'floor') {
    return Math.floor(value * factor) / factor;
  }
  return Math.round(value * factor) / factor;
}

/** Indicador com os campos necessários para o cálculo de SI. */
interface IndicatorData {
  value: number;
  valueReference: number;
  threshold: number | null;
  direction: Direction;
  component: IndicatorComponent;
}

/** Passo 5 (7.4.7): Padronização do indicador. SI não é limitado entre 0 e 1. */
export function computeSI(ind: IndicatorData): number {
  if (ind.direction === Direction.increases_with_condition) {
    return ind.value / ind.valueReference;
  }
  // decreases_with_condition: SI = (T − I) / (T − Rv)
  const t = ind.threshold as number;
  return (t - ind.value) / (t - ind.valueReference);
}

/**
 * Passos 5–6 (7.4.7, 7.4.8): Condição por ecossistema.
 * Recebe os indicadores de um único ecossistema, calcula SI de cada um,
 * separa por componente, faz média de estrutura (Cs) e composição (Cc),
 * e devolve C = (Cs + Cc) / 2, arredondado a 3 casas.
 */
export function computeC(indicators: IndicatorData[]): number {
  const structureSIs: number[] = [];
  const compositionSIs: number[] = [];

  for (const ind of indicators) {
    const si = computeSI(ind);
    if (ind.component === IndicatorComponent.structure) {
      structureSIs.push(si);
    } else {
      compositionSIs.push(si);
    }
  }

  const avg = (arr: number[]): number =>
    arr.length === 0 ? 0 : arr.reduce((a, b) => a + b, 0) / arr.length;

  const cs = avg(structureSIs);
  const cc = avg(compositionSIs);
  return round((cs + cc) / 2, 3);
}

/**
 * Passo 7 (7.4.9, 7.4.10): Condição ajustada pela área.
 * Ca = E × C por ecossistema; Ca_total = soma dos Ca.
 */
export function computeCa(
  indicators: IndicatorData[],
  extent: number,
): number {
  const c = computeC(indicators);
  return round(extent * c, 3);
}

/**
 * Passos 11–14 (7.6.8 e seguintes): NBO e créditos.
 *
 * NBO = (Ca_t − Ca_0 × (1 + t × B)) × (1 − leakage)
 *
 * O Framework escreve "− L_t" mas os exemplos aplicam leakage como multiplicação
 * (e.g. × 0.9). Seguimos a versão multiplicativa até haver issue da ferramenta
 * de vazamento.
 *
 * NC = NBO × 100; Buffer = NC × 0.2; NNC = NC − Buffer. Todos inteiros.
 */
export function computeCredits(
  input: {
    ca0: number;
    caT: number;
    t: number;
    b: number;
    leakage: number;
  },
  mode: 'floor' | 'round' = ROUNDING_MODE,
): { nbo: number; nc: number; buffer: number; nnc: number } {
  const nbo = round(
    (input.caT - input.ca0 * (1 + input.t * input.b)) * (1 - input.leakage),
    3,
    mode,
  );
  const nc = round(nbo * 100, 0, mode);
  const buffer = round(nc * 0.2, 0, mode);
  const nnc = nc - buffer;
  return { nbo, nc, buffer, nnc };
}

export const CALENDAR_YEAR_THRESHOLD = 1900;
const MS_PER_YEAR = 365.25 * 24 * 60 * 60 * 1000;

/**
 * Determina o parâmetro `t` (anos decorridos) conforme seção 7.6.8 (p. 94) do
 * Nature Framework v1.0:
 * - Primeiro período: anos decorridos desde o início do projeto.
 * - Períodos subsequentes: anos decorridos desde o período/verificação anterior.
 *
 * Quando `yearT` representa um ano calendário (>= 1900, ex.: 2025, 2026),
 * calcula o intervalo entre anos/datas sem jamais usar o ano bruto como `t`.
 */
export function computeElapsedYears(input: {
  yearT: number;
  startDate?: Date | null;
  endDate?: Date | null;
  projectLifetimeStart?: Date | null;
  previousPeriod: {
    yearT: number;
    endDate?: Date | null;
  } | null;
}): number {
  const { yearT, startDate, endDate, projectLifetimeStart, previousPeriod } =
    input;

  if (yearT < CALENDAR_YEAR_THRESHOLD) {
    if (
      previousPeriod &&
      previousPeriod.yearT < CALENDAR_YEAR_THRESHOLD &&
      yearT > previousPeriod.yearT
    ) {
      return yearT - previousPeriod.yearT;
    }
    return yearT;
  }

  if (previousPeriod) {
    if (
      previousPeriod.yearT >= CALENDAR_YEAR_THRESHOLD &&
      yearT > previousPeriod.yearT
    ) {
      return yearT - previousPeriod.yearT;
    }

    if (previousPeriod.endDate && endDate) {
      const diffMs = endDate.getTime() - previousPeriod.endDate.getTime();
      if (diffMs > 0) {
        return round(diffMs / MS_PER_YEAR, 3);
      }
    }
  } else {
    const referenceStart = projectLifetimeStart ?? startDate ?? null;
    if (referenceStart) {
      const startYear = referenceStart.getUTCFullYear();
      if (yearT > startYear) {
        return yearT - startYear;
      }

      if (endDate) {
        const nextDayAfterEnd = new Date(endDate);
        nextDayAfterEnd.setUTCDate(nextDayAfterEnd.getUTCDate() + 1);
        const fullYearDiff = nextDayAfterEnd.getUTCFullYear() - startYear;
        if (fullYearDiff > 0) {
          return fullYearDiff;
        }
        const diffMs = nextDayAfterEnd.getTime() - referenceStart.getTime();
        if (diffMs > 0) {
          return round(diffMs / MS_PER_YEAR, 3);
        }
      }
    }
  }

  if (startDate && endDate) {
    const nextDayAfterEnd = new Date(endDate);
    nextDayAfterEnd.setUTCDate(nextDayAfterEnd.getUTCDate() + 1);
    const diffMs = nextDayAfterEnd.getTime() - startDate.getTime();
    if (diffMs > 0) {
      return round(diffMs / MS_PER_YEAR, 3);
    }
  }

  return 1;
}

@Injectable()
export class CreditsService {
  constructor(private readonly prisma: PrismaService) {}

  private async loadProjectPeriods(projectId: string, periodId: string) {
    const periods = await this.prisma.monitoringPeriod.findMany({
      where: { projectId },
      orderBy: { startDate: 'asc' },
      include: { creditResult: true },
    });

    const currentIndex = periods.findIndex((p) => p.id === periodId);
    if (currentIndex === -1) {
      throw new NotFoundException('Período não encontrado');
    }

    const isFirstPeriod = currentIndex === 0;
    const previousPeriod = isFirstPeriod ? null : periods[currentIndex - 1];

    return {
      periods,
      currentIndex,
      isFirstPeriod,
      previousPeriod,
    };
  }

  /**
   * Identifica se o período é o primeiro do projeto ou um período subsequente,
   * retornando o período imediatamente anterior do mesmo projeto na ordem
   * cronológica (`startDate: 'asc'`).
   *
   * Segue a continuidade cronológica exigida pela seção 8.1.1 do
   * Nature Framework v1.0, sem pular períodos intermediários.
   */
  async findPreviousPeriod(projectId: string, periodId: string) {
    const { isFirstPeriod, previousPeriod } = await this.loadProjectPeriods(
      projectId,
      periodId,
    );

    return {
      isFirstPeriod,
      previousPeriod,
    };
  }

  /**
   * Valida a integridade da sequência cronológica de períodos até o período
   * atual (Nature Framework v1.0, seção 8.1.1):
   * - Sem sobreposição com períodos anteriores;
   * - Sem lacunas (períodos desconectados);
   * - Ano T não regressivo;
   * - Todos os períodos precedentes com `CreditResult` calculado.
   */
  private assertValidPeriodSequence(
    periods: Array<{
      id: string;
      startDate?: Date | null;
      endDate?: Date | null;
      yearT: number;
      creditResult: unknown;
    }>,
    currentIndex: number,
  ): void {
    for (let i = 0; i < currentIndex; i++) {
      const prev = periods[i];
      const next = periods[i + 1];

      if (next.startDate && prev.endDate) {
        if (next.startDate <= prev.endDate) {
          throw new BadRequestException(
            'Período fora de sequência: há sobreposição entre períodos do projeto',
          );
        }

        const expectedNextDay = new Date(prev.endDate);
        expectedNextDay.setUTCDate(expectedNextDay.getUTCDate() + 1);
        if (
          next.startDate.toISOString().slice(0, 10) !==
          expectedNextDay.toISOString().slice(0, 10)
        ) {
          throw new BadRequestException(
            'Período desconectado da sequência do projeto: há intervalo entre períodos consecutivos',
          );
        }
      }

      if (next.yearT < prev.yearT) {
        throw new BadRequestException(
          'Período fora de sequência: o ano T não pode ser anterior ao do período precedente',
        );
      }

      if (!prev.creditResult) {
        throw new BadRequestException(
          'O período anterior ainda não possui resultado de crédito calculado',
        );
      }
    }
  }

  private computeBaselineCa0(
    activities: Array<{
      indicators: Array<{
        id: string;
        valueBaseline: number | null;
        valueReference: number | null;
        threshold: number | null;
        direction: Direction | null;
        component: IndicatorComponent | null;
        locationId: string | null;
      }>;
    }>,
    ecosystemExtent: Map<string, number>,
  ): number {
    // Ca_0 de baseline: mesmos indicadores, usando valueBaseline
    // Simplificação: mesma extensão E para Ca_0 e Ca_t
    const baselineByLocation = new Map<string, IndicatorData[]>();
    const seenIndicators = new Set<string>();

    for (const activity of activities) {
      for (const indicator of activity.indicators) {
        if (seenIndicators.has(indicator.id)) continue;
        seenIndicators.add(indicator.id);

        if (
          indicator.valueBaseline === null ||
          indicator.valueReference === null ||
          indicator.direction === null ||
          indicator.component === null ||
          (indicator.direction === Direction.decreases_with_condition &&
            indicator.threshold === null)
        ) {
          continue;
        }

        const locId = indicator.locationId ?? '__none__';
        const inds = baselineByLocation.get(locId) ?? [];
        inds.push({
          value: indicator.valueBaseline,
          valueReference: indicator.valueReference,
          threshold: indicator.threshold,
          direction: indicator.direction,
          component: indicator.component,
        });
        baselineByLocation.set(locId, inds);
      }
    }

    if (baselineByLocation.size === 0) {
      throw new BadRequestException(
        'O primeiro período exige ao menos um indicador com baseline válido para cálculo',
      );
    }

    let ca0 = 0;
    for (const [locId, indicators] of baselineByLocation) {
      const extent = ecosystemExtent.get(locId) ?? 0;
      ca0 += computeCa(indicators, extent);
    }

    return round(ca0, 3);
  }

  /**
   * Calcula e salva os créditos de um período de monitoramento.
   *
   * Primeiro período: Ca_0 vem de valueBaseline dos indicadores (seção 7.4).
   * Períodos subsequentes: identifica o período imediatamente anterior do mesmo
   * projeto ordenado cronologicamente por `startDate` (seção 8.1.1).
   *
   * Simplificações da implementação atual do Arthemis:
   * - Mesma extensão E para Ca_0 e Ca_t (o schema guarda uma única extensão por local).
   * - Nos períodos subsequentes (Etapa 3), será utilizado `previousPeriod.creditResult.qhaGross`
   *   como baseline efetiva em vez do último painel isolado (seção 7.6.13, item 1).
   */
  async calculate(periodId: string, b: number, leakage: number) {
    const period = await this.prisma.monitoringPeriod.findUnique({
      where: { id: periodId },
      include: {
        project: {
          include: {
            locations: true,
            activities: {
              include: {
                indicators: {
                  include: {
                    observations: {
                      where: { periodId, deletedAt: null },
                    },
                  },
                },
              },
            },
          },
        },
      },
    });

    if (!period) throw new NotFoundException('Período não encontrado');

    const { project } = period;

    // Coletar todas as observações do período
    const allObservations: Array<{
      date: Date;
      value: number;
      indicator: {
        valueReference: number | null;
        threshold: number | null;
        direction: Direction;
        component: IndicatorComponent;
        locationId: string | null;
      };
    }> = [];

    for (const activity of project.activities) {
      for (const indicator of activity.indicators) {
        if (!indicator.direction || !indicator.component) continue;
        for (const obs of indicator.observations) {
          if (obs.date === null || obs.value === null) continue;
          allObservations.push({
            date: obs.date,
            value: obs.value,
            indicator: {
              valueReference: indicator.valueReference,
              threshold: indicator.threshold,
              direction: indicator.direction,
              component: indicator.component,
              locationId: indicator.locationId,
            },
          });
        }
      }
    }

    if (allObservations.length === 0) {
      throw new BadRequestException(
        'O período não possui observações para cálculo',
      );
    }

    // Agrupar observações por data (painel)
    const panels = new Map<
      string,
      typeof allObservations
    >();
    for (const obs of allObservations) {
      const key = obs.date.toISOString().slice(0, 10);
      const panel = panels.get(key) ?? [];
      panel.push(obs);
      panels.set(key, panel);
    }

    // Mapa de ecossistema -> extensão
    const ecosystemExtent = new Map<string, number>();
    for (const loc of project.locations) {
      const ecoKey = loc.id;
      ecosystemExtent.set(ecoKey, loc.extent ?? 0);
    }

    // Calcular Ca por painel
    const panelCas: number[] = [];

    for (const [, panelObs] of panels) {
      // Agrupar indicadores do painel por locationId (ecossistema)
      const byLocation = new Map<string, IndicatorData[]>();

      for (const obs of panelObs) {
        const locId = obs.indicator.locationId ?? '__none__';
        const inds = byLocation.get(locId) ?? [];
        inds.push({
          value: obs.value,
          valueReference: obs.indicator.valueReference ?? 0,
          threshold: obs.indicator.threshold,
          direction: obs.indicator.direction,
          component: obs.indicator.component,
        });
        byLocation.set(locId, inds);
      }

      let caTotal = 0;
      for (const [locId, indicators] of byLocation) {
        const extent = ecosystemExtent.get(locId) ?? 0;
        caTotal += computeCa(indicators, extent);
      }

      panelCas.push(round(caTotal, 3));
    }

    // Ca_t = média aritmética dos Ca dos painéis (Passo 9, 7.6.3–7.6.4)
    const caT =
      round(panelCas.reduce((a, c) => a + c, 0) / panelCas.length, 3);

    const { periods, currentIndex, isFirstPeriod, previousPeriod } =
      await this.loadProjectPeriods(period.projectId, period.id);

    this.assertValidPeriodSequence(periods, currentIndex);

    let ca0: number;
    let effectiveB: number;

    if (isFirstPeriod) {
      ca0 = this.computeBaselineCa0(project.activities, ecosystemExtent);
      effectiveB = b;
    } else {
      if (!previousPeriod?.creditResult) {
        throw new BadRequestException(
          'O período anterior ainda não possui resultado de crédito calculado',
        );
      }

      // Simplificação da implementação atual do Arthemis: utiliza o qhaGross do
      // resultado anterior como baseline efetiva (em vez do último painel isolado
      // previsto na seção 7.6.13, item 1 do Nature Framework v1.0).
      ca0 = previousPeriod.creditResult.qhaGross;
      // Seção 7.6.13, item 2: utiliza o parâmetro dinâmico B do período anterior.
      effectiveB = previousPeriod.creditResult.b;
    }

    const t = computeElapsedYears({
      yearT: period.yearT,
      startDate: period.startDate,
      endDate: period.endDate,
      projectLifetimeStart: project.lifetimeStart,
      previousPeriod: isFirstPeriod ? null : previousPeriod,
    });

    const credits = computeCredits({
      ca0,
      caT,
      t,
      b: effectiveB,
      leakage,
    });

    // Upsert: recalcular atualiza o registro existente
    const result = await this.prisma.creditResult.upsert({
      where: { periodId },
      create: {
        periodId,
        qhaGross: caT,
        b,
        leakage,
        nbo: credits.nbo,
        nc: credits.nc,
        buffer: credits.buffer,
        nnc: credits.nnc,
      },
      update: {
        qhaGross: caT,
        b,
        leakage,
        nbo: credits.nbo,
        nc: credits.nc,
        buffer: credits.buffer,
        nnc: credits.nnc,
      },
    });

    return result;
  }
}
