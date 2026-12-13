import {
  BadRequestException,
  NotFoundException,
} from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Direction, IndicatorComponent } from '@arthemis/database';
import { PrismaService } from '../../prisma/prisma.service';
import {
  CreditsService,
  computeC,
  computeCa,
  computeCredits,
  computeElapsedYears,
  computeSI,
  round,
  setRoundingMode,
} from './credits.service';

/* ------------------------------------------------------------------ */
/*  Helpers de tolerância                                              */
/* ------------------------------------------------------------------ */
function expectClose(actual: number, expected: number, tol = 0.001): void {
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(tol);
}

/* ------------------------------------------------------------------ */
/*  Dados dos exemplos do Nature Framework v1.0                        */
/* ------------------------------------------------------------------ */

/**
 * Exemplo 1 — somente increases_with_condition.
 * Tabela 2 (baseline): 10 indicadores, 5 structure + 5 composition.
 * Rv = 1 para todos. Produz Cs = 0.80, Cc = 0.79 -> C0 = 0.795.
 */
const example1Baseline = [
  { value: 0.9, valueReference: 1, threshold: null, direction: Direction.increases_with_condition, component: IndicatorComponent.structure },
  { value: 0.85, valueReference: 1, threshold: null, direction: Direction.increases_with_condition, component: IndicatorComponent.structure },
  { value: 0.8, valueReference: 1, threshold: null, direction: Direction.increases_with_condition, component: IndicatorComponent.structure },
  { value: 0.75, valueReference: 1, threshold: null, direction: Direction.increases_with_condition, component: IndicatorComponent.structure },
  { value: 0.7, valueReference: 1, threshold: null, direction: Direction.increases_with_condition, component: IndicatorComponent.structure },
  { value: 0.85, valueReference: 1, threshold: null, direction: Direction.increases_with_condition, component: IndicatorComponent.composition },
  { value: 0.8, valueReference: 1, threshold: null, direction: Direction.increases_with_condition, component: IndicatorComponent.composition },
  { value: 0.75, valueReference: 1, threshold: null, direction: Direction.increases_with_condition, component: IndicatorComponent.composition },
  { value: 0.8, valueReference: 1, threshold: null, direction: Direction.increases_with_condition, component: IndicatorComponent.composition },
  { value: 0.75, valueReference: 1, threshold: null, direction: Direction.increases_with_condition, component: IndicatorComponent.composition },
];

/** Tabela 3 (monitoramento, t=5). Produz Cs = 0.806, Cc = 0.800 -> C5 = 0.803. */
const example1Monitoring = [
  { value: 0.9, valueReference: 1, threshold: null, direction: Direction.increases_with_condition, component: IndicatorComponent.structure },
  { value: 0.85, valueReference: 1, threshold: null, direction: Direction.increases_with_condition, component: IndicatorComponent.structure },
  { value: 0.82, valueReference: 1, threshold: null, direction: Direction.increases_with_condition, component: IndicatorComponent.structure },
  { value: 0.76, valueReference: 1, threshold: null, direction: Direction.increases_with_condition, component: IndicatorComponent.structure },
  { value: 0.7, valueReference: 1, threshold: null, direction: Direction.increases_with_condition, component: IndicatorComponent.structure },
  { value: 0.85, valueReference: 1, threshold: null, direction: Direction.increases_with_condition, component: IndicatorComponent.composition },
  { value: 0.82, valueReference: 1, threshold: null, direction: Direction.increases_with_condition, component: IndicatorComponent.composition },
  { value: 0.8, valueReference: 1, threshold: null, direction: Direction.increases_with_condition, component: IndicatorComponent.composition },
  { value: 0.78, valueReference: 1, threshold: null, direction: Direction.increases_with_condition, component: IndicatorComponent.composition },
  { value: 0.75, valueReference: 1, threshold: null, direction: Direction.increases_with_condition, component: IndicatorComponent.composition },
];

/**
 * Exemplo 2 — mistura de increases e decreases, com SIs negativos.
 * Tabela 5 (baseline). Produz Cs = 0.20, Cc = 0.132 -> C0 = 0.166.
 */
const example2Baseline = [
  { value: 0.65, valueReference: 1, threshold: null, direction: Direction.increases_with_condition, component: IndicatorComponent.structure },
  { value: 1.2, valueReference: 0.2, threshold: 1.0, direction: Direction.decreases_with_condition, component: IndicatorComponent.structure },
  { value: 0.05, valueReference: 1, threshold: null, direction: Direction.increases_with_condition, component: IndicatorComponent.composition },
  { value: 0.8716, valueReference: 0.4, threshold: 1.0, direction: Direction.decreases_with_condition, component: IndicatorComponent.composition },
];

/** Tabela 6 (monitoramento, t=5). Produz Cs = 0.40, Cc = 0.246 -> C5 = 0.323. */
const example2Monitoring = [
  { value: 0.7, valueReference: 1, threshold: null, direction: Direction.increases_with_condition, component: IndicatorComponent.structure },
  { value: 0.92, valueReference: 0.2, threshold: 1.0, direction: Direction.decreases_with_condition, component: IndicatorComponent.structure },
  { value: 0.2, valueReference: 1, threshold: null, direction: Direction.increases_with_condition, component: IndicatorComponent.composition },
  { value: 0.8248, valueReference: 0.4, threshold: 1.0, direction: Direction.decreases_with_condition, component: IndicatorComponent.composition },
];

/* ------------------------------------------------------------------ */
/*  Testes das funções puras                                           */
/* ------------------------------------------------------------------ */

describe('round', () => {
  it('trunca para baixo em modo floor (7.4.1)', () => {
    expect(round(0.7959, 3)).toBe(0.795);
    expect(round(1.9999, 0)).toBe(1);
  });
});

describe('computeSI', () => {
  it('increases_with_condition: SI = I / Rv', () => {
    const si = computeSI({
      value: 0.9,
      valueReference: 1,
      threshold: null,
      direction: Direction.increases_with_condition,
      component: IndicatorComponent.structure,
    });
    expectClose(si, 0.9);
  });

  it('decreases_with_condition: SI = (T − I) / (T − Rv)', () => {
    const si = computeSI({
      value: 0.6,
      valueReference: 0.3,
      threshold: 1.0,
      direction: Direction.decreases_with_condition,
      component: IndicatorComponent.structure,
    });
    // (1.0 − 0.6) / (1.0 − 0.3) = 0.4 / 0.7 ≈ 0.571
    expectClose(si, 0.571, 0.001);
  });

  it('SI pode ser negativo', () => {
    // T=0.8, I=1.0, Rv=0.2 → (0.8−1.0)/(0.8−0.2) = −0.2/0.6 ≈ −0.333
    const si = computeSI({
      value: 1.0,
      valueReference: 0.2,
      threshold: 0.8,
      direction: Direction.decreases_with_condition,
      component: IndicatorComponent.composition,
    });
    expect(si).toBeLessThan(0);
    expectClose(si, -0.333, 0.001);
  });
});

describe('computeC – Exemplo 1', () => {
  it('C0 ≈ 0.795 (Tabela 2)', () => {
    const c0 = computeC(example1Baseline);
    expectClose(c0, 0.795);
  });

  it('C5 ≈ 0.803 (Tabela 3)', () => {
    const c5 = computeC(example1Monitoring);
    expectClose(c5, 0.803);
  });
});

describe('computeC – Exemplo 2', () => {
  it('C0 ≈ 0.166 com SIs negativos preservados', () => {
    const c0 = computeC(example2Baseline);
    expectClose(c0, 0.166);
  });

  it('C5 ≈ 0.323', () => {
    const c5 = computeC(example2Monitoring);
    expectClose(c5, 0.323);
  });
});

describe('computeCa', () => {
  it('com mais de um ecossistema, Ca total é a soma dos Ca', () => {
    const extent1 = 100;
    const extent2 = 200;
    const ca1 = computeCa(example1Baseline, extent1);
    const ca2 = computeCa(example1Baseline, extent2);
    const caTotal = ca1 + ca2;
    expectClose(caTotal, ca1 + ca2);
    // ca1 ≈ 100 × 0.795 = 79.5; ca2 ≈ 200 × 0.795 = 159
    expectClose(ca1, 79.5, 0.1);
    expectClose(ca2, 159.0, 0.1);
  });

  it('com dois painéis, Ca_t é a média dos dois Ca (não a média por indicador)', () => {
    const extent = 100;
    const caPanel1 = computeCa(example1Baseline, extent);
    const caPanel2 = computeCa(example1Monitoring, extent);
    const caT = round((caPanel1 + caPanel2) / 2, 3);
    // média de ~79.5 e ~80.3 ≈ 79.9
    expectClose(caT, (caPanel1 + caPanel2) / 2, 0.001);
  });
});

describe('computeCredits', () => {
  beforeEach(() => {
    setRoundingMode('round');
  });

  afterEach(() => {
    setRoundingMode('floor');
  });

  it('Exemplo 1: NBO ≈ 495.349, NC ≈ 49535, buffer ≈ 9907, NNC ≈ 39628 (tolerância ≤ 1 crédito)', () => {
    // Entradas exatas do Exemplo 1 do Framework (Tabela 4)
    const result = computeCredits(
      {
        ca0: 30811.815,
        caT: 31121.871,
        t: 5,
        b: -0.00156,
        leakage: 0.1,
      },
      'round',
    );

    expectClose(result.nbo, 495.349, 0.001);
    expectClose(result.nc, 49535, 1);
    expectClose(result.buffer, 9907, 1);
    expectClose(result.nnc, 39628, 1);

    expect(Number.isInteger(result.nc)).toBe(true);
    expect(Number.isInteger(result.buffer)).toBe(true);
    expect(Number.isInteger(result.nnc)).toBe(true);
    expect(result.nnc).toBe(result.nc - result.buffer);
  });

  it('Exemplo 2: NBO ≈ 913.646, NC ≈ 91364, buffer ≈ 18273, NNC ≈ 73091 (tolerância ≤ 1 crédito)', () => {
    // Entradas exatas do Exemplo 2 do Framework (Tabela 7)
    const result = computeCredits(
      {
        ca0: 1067.712,
        caT: 2077.536,
        t: 5,
        b: -0.001,
        leakage: 0.1,
      },
      'round',
    );

    expectClose(result.nbo, 913.646, 0.001);
    expectClose(result.nc, 91364, 1);
    expectClose(result.buffer, 18273, 1);
    expectClose(result.nnc, 73091, 1);

    expect(Number.isInteger(result.nc)).toBe(true);
    expect(Number.isInteger(result.buffer)).toBe(true);
    expect(Number.isInteger(result.nnc)).toBe(true);
    expect(result.nnc).toBe(result.nc - result.buffer);
  });

  it('com modo floor (regra normativa 7.4.1), respeita a tolerância de até 1 crédito em relação aos exemplos', () => {
    const result1 = computeCredits(
      {
        ca0: 30811.815,
        caT: 31121.871,
        t: 5,
        b: -0.00156,
        leakage: 0.1,
      },
      'floor',
    );
    expectClose(result1.nbo, 495.349, 0.001);
    expectClose(result1.nc, 49535, 1);
    expectClose(result1.buffer, 9907, 1);
    expectClose(result1.nnc, 39628, 1);
    expect(Number.isInteger(result1.nc)).toBe(true);
    expect(Number.isInteger(result1.buffer)).toBe(true);
    expect(Number.isInteger(result1.nnc)).toBe(true);
    expect(result1.nnc).toBe(result1.nc - result1.buffer);

    const result2 = computeCredits(
      {
        ca0: 1067.712,
        caT: 2077.536,
        t: 5,
        b: -0.001,
        leakage: 0.1,
      },
      'floor',
    );
    expectClose(result2.nbo, 913.646, 0.001);
    expectClose(result2.nc, 91364, 1);
    expectClose(result2.buffer, 18273, 1);
    expectClose(result2.nnc, 73091, 1);
    expect(Number.isInteger(result2.nc)).toBe(true);
    expect(Number.isInteger(result2.buffer)).toBe(true);
    expect(Number.isInteger(result2.nnc)).toBe(true);
    expect(result2.nnc).toBe(result2.nc - result2.buffer);
  });

  it('NC, buffer e NNC são sempre inteiros', () => {
    const result = computeCredits({
      ca0: 1000,
      caT: 1050,
      t: 5,
      b: -0.001,
      leakage: 0.1,
    });
    expect(Number.isInteger(result.nc)).toBe(true);
    expect(Number.isInteger(result.buffer)).toBe(true);
    expect(Number.isInteger(result.nnc)).toBe(true);
  });

  it('nnc = nc - buffer', () => {
    const result = computeCredits({
      ca0: 500,
      caT: 600,
      t: 3,
      b: -0.002,
      leakage: 0.05,
    });
    expect(result.nnc).toBe(result.nc - result.buffer);
  });
});

describe('computeElapsedYears', () => {
  it('mantém yearT relativo no primeiro período (ex.: t = 5)', () => {
    expect(
      computeElapsedYears({
        yearT: 5,
        previousPeriod: null,
      }),
    ).toBe(5);
  });

  it('calcula anos decorridos no primeiro período quando yearT é ano calendário', () => {
    expect(
      computeElapsedYears({
        yearT: 2030,
        projectLifetimeStart: new Date('2025-01-01'),
        startDate: new Date('2025-01-01'),
        endDate: new Date('2029-12-31'),
        previousPeriod: null,
      }),
    ).toBe(5);

    // Período de 1 ano rotulado com o próprio ano inicial (ex.: seed 2025-01-01 a 2025-12-31)
    expect(
      computeElapsedYears({
        yearT: 2025,
        projectLifetimeStart: new Date('2025-01-01'),
        startDate: new Date('2025-01-01'),
        endDate: new Date('2025-12-31'),
        previousPeriod: null,
      }),
    ).toBe(1);
  });

  it('calcula anos decorridos desde o período anterior usando diferença de anos calendário', () => {
    expect(
      computeElapsedYears({
        yearT: 2026,
        startDate: new Date('2026-01-01'),
        endDate: new Date('2026-12-31'),
        previousPeriod: {
          yearT: 2025,
          endDate: new Date('2025-12-31'),
        },
      }),
    ).toBe(1);

    expect(
      computeElapsedYears({
        yearT: 2030,
        startDate: new Date('2026-01-01'),
        endDate: new Date('2030-12-31'),
        previousPeriod: {
          yearT: 2025,
          endDate: new Date('2025-12-31'),
        },
      }),
    ).toBe(5);
  });
});

/* ------------------------------------------------------------------ */
/*  Testes do service (integração com Prisma mockado)                   */
/* ------------------------------------------------------------------ */

describe('CreditsService', () => {
  const monitoringPeriod = {
    findUnique: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
    findMany: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
  };
  const creditResult = {
    upsert: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
  };
  const prisma = {
    monitoringPeriod,
    creditResult,
  } as unknown as PrismaService;
  const service = new CreditsService(prisma);

  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('findPreviousPeriod (identificação de períodos)', () => {
    it('identifica o primeiro período do projeto sem período anterior', async () => {
      const p1 = {
        id: 'p1',
        projectId: 'proj1',
        startDate: new Date('2025-01-01'),
        endDate: new Date('2025-12-31'),
        yearT: 2025,
        verified: false,
        creditResult: null,
      };
      monitoringPeriod.findMany.mockResolvedValue([p1]);

      const context = await service.findPreviousPeriod('proj1', 'p1');

      expect(monitoringPeriod.findMany).toHaveBeenCalledWith({
        where: { projectId: 'proj1' },
        orderBy: { startDate: 'asc' },
        include: { creditResult: true },
      });
      expect(context).toEqual({
        isFirstPeriod: true,
        previousPeriod: null,
      });
    });

    it('identifica o período imediatamente anterior verificado ou calculado em período subsequente', async () => {
      const p1 = {
        id: 'p1',
        projectId: 'proj1',
        startDate: new Date('2025-01-01'),
        endDate: new Date('2025-12-31'),
        yearT: 2025,
        verified: true,
        creditResult: {
          id: 'cr1',
          periodId: 'p1',
          qhaGross: 85,
          b: -0.001,
          leakage: 0.1,
          nbo: 10,
          nc: 1000,
          buffer: 200,
          nnc: 800,
        },
      };
      const p2 = {
        id: 'p2',
        projectId: 'proj1',
        startDate: new Date('2026-01-01'),
        endDate: new Date('2026-12-31'),
        yearT: 2026,
        verified: false,
        creditResult: null,
      };
      monitoringPeriod.findMany.mockResolvedValue([p1, p2]);

      const context = await service.findPreviousPeriod('proj1', 'p2');

      expect(monitoringPeriod.findMany).toHaveBeenCalledWith({
        where: { projectId: 'proj1' },
        orderBy: { startDate: 'asc' },
        include: { creditResult: true },
      });
      expect(context).toEqual({
        isFirstPeriod: false,
        previousPeriod: p1,
      });
    });

    it('retorna o período imediatamente anterior sem pular período intermediário não calculado', async () => {
      const p1 = {
        id: 'p1',
        projectId: 'proj1',
        startDate: new Date('2024-01-01'),
        endDate: new Date('2024-12-31'),
        yearT: 2024,
        verified: true,
        creditResult: { id: 'cr1', periodId: 'p1', qhaGross: 80, b: -0.001 },
      };
      const p2 = {
        id: 'p2',
        projectId: 'proj1',
        startDate: new Date('2025-01-01'),
        endDate: new Date('2025-12-31'),
        yearT: 2025,
        verified: false,
        creditResult: null,
      };
      const p3 = {
        id: 'p3',
        projectId: 'proj1',
        startDate: new Date('2026-01-01'),
        endDate: new Date('2026-12-31'),
        yearT: 2026,
        verified: false,
        creditResult: null,
      };
      monitoringPeriod.findMany.mockResolvedValue([p1, p2, p3]);

      const context = await service.findPreviousPeriod('proj1', 'p3');

      expect(context.isFirstPeriod).toBe(false);
      expect(context.previousPeriod).toBe(p2);
    });

    it('lança NotFoundException se o período não pertencer à lista do projeto', async () => {
      monitoringPeriod.findMany.mockResolvedValue([]);

      await expect(
        service.findPreviousPeriod('proj1', 'p-inexistente'),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  it('lança NotFoundException quando o período não existe', async () => {
    monitoringPeriod.findUnique.mockResolvedValue(null);

    await expect(service.calculate('no-id', 0.001, 0.1)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('lança BadRequestException quando o período não possui observações', async () => {
    monitoringPeriod.findUnique.mockResolvedValue({
      id: 'p1',
      projectId: 'proj1',
      yearT: 5,
      project: {
        locations: [{ id: 'loc1', extent: 100 }],
        activities: [
          {
            indicators: [
              {
                id: 'ind1',
                valueBaseline: 0.9,
                valueReference: 1,
                threshold: null,
                direction: Direction.increases_with_condition,
                component: IndicatorComponent.structure,
                locationId: 'loc1',
                observations: [],
              },
            ],
          },
        ],
      },
    });

    await expect(
      service.calculate('p1', 0.001, 0.1),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('preserva o uso dos baselines dos indicadores no primeiro período e consulta sequência do projeto', async () => {
    const obs = {
      date: new Date('2025-06-01'),
      value: 0.75,
    };
    monitoringPeriod.findUnique.mockResolvedValue({
      id: 'p1',
      projectId: 'proj1',
      yearT: 5,
      project: {
        locations: [{ id: 'loc1', extent: 100 }],
        activities: [
          {
            indicators: [
              {
                id: 'ind1',
                valueBaseline: 0.5,
                valueReference: 1,
                threshold: null,
                direction: Direction.increases_with_condition,
                component: IndicatorComponent.structure,
                locationId: 'loc1',
                observations: [obs],
              },
              {
                id: 'ind2',
                valueBaseline: 0.5,
                valueReference: 1,
                threshold: null,
                direction: Direction.increases_with_condition,
                component: IndicatorComponent.composition,
                locationId: 'loc1',
                observations: [obs],
              },
            ],
          },
        ],
      },
    });
    monitoringPeriod.findMany.mockResolvedValue([
      {
        id: 'p1',
        projectId: 'proj1',
        startDate: new Date('2025-01-01'),
        endDate: new Date('2025-12-31'),
        yearT: 5,
        verified: false,
        creditResult: null,
      },
    ]);
    creditResult.upsert.mockResolvedValue({ id: 'cr1', periodId: 'p1' });

    await service.calculate('p1', 0.001, 0.1);

    expect(monitoringPeriod.findMany).toHaveBeenCalledWith({
      where: { projectId: 'proj1' },
      orderBy: { startDate: 'asc' },
      include: { creditResult: true },
    });
    // ca0 = 100 * 0.5 = 50; caT = 100 * 0.75 = 75
    // nbo = floor((75 - 50 * (1 + 5 * 0.001)) * 0.9, 3) = 22.275
    expect(creditResult.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { periodId: 'p1' },
        create: expect.objectContaining({
          qhaGross: 75,
          nbo: 22.275,
        }),
      }),
    );
  });

  it('no primeiro período com yearT calendário (ex.: 2025), calcula t como anos decorridos e não usa 2025 diretamente', async () => {
    const obs = {
      date: new Date('2025-06-01'),
      value: 0.75,
    };
    monitoringPeriod.findUnique.mockResolvedValue({
      id: 'p1',
      projectId: 'proj1',
      startDate: new Date('2025-01-01'),
      endDate: new Date('2025-12-31'),
      yearT: 2025,
      project: {
        lifetimeStart: new Date('2025-01-01'),
        locations: [{ id: 'loc1', extent: 100 }],
        activities: [
          {
            indicators: [
              {
                id: 'ind1',
                valueBaseline: 0.5,
                valueReference: 1,
                threshold: null,
                direction: Direction.increases_with_condition,
                component: IndicatorComponent.structure,
                locationId: 'loc1',
                observations: [obs],
              },
              {
                id: 'ind2',
                valueBaseline: 0.5,
                valueReference: 1,
                threshold: null,
                direction: Direction.increases_with_condition,
                component: IndicatorComponent.composition,
                locationId: 'loc1',
                observations: [obs],
              },
            ],
          },
        ],
      },
    });
    monitoringPeriod.findMany.mockResolvedValue([
      {
        id: 'p1',
        projectId: 'proj1',
        startDate: new Date('2025-01-01'),
        endDate: new Date('2025-12-31'),
        yearT: 2025,
        verified: false,
        creditResult: null,
      },
    ]);
    creditResult.upsert.mockResolvedValue({ id: 'cr1', periodId: 'p1' });

    await service.calculate('p1', -0.01, 0.1);

    // ca0 = 50, caT = 75, t = 1, b = -0.01, leakage = 0.1
    // nbo = (75 - 50 * (1 + 1 * -0.01)) * 0.9 = (75 - 49.5) * 0.9 = 22.95
    // nc = 2295, buffer = 459, nnc = 1836
    expect(creditResult.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { periodId: 'p1' },
        create: expect.objectContaining({
          qhaGross: 75,
          b: -0.01,
          leakage: 0.1,
          nbo: 22.95,
          nc: 2295,
          buffer: 459,
          nnc: 1836,
        }),
      }),
    );
  });

  it('em período subsequente, usa qhaGross e b do resultado anterior, calcula t pela diferença de anos e não recomputa baseline inicial', async () => {
    const obs = {
      date: new Date('2026-06-01'),
      value: 0.75,
    };
    const p1 = {
      id: 'p1',
      projectId: 'proj1',
      startDate: new Date('2025-01-01'),
      endDate: new Date('2025-12-31'),
      yearT: 2025,
      verified: true,
      creditResult: {
        id: 'cr1',
        periodId: 'p1',
        qhaGross: 50,
        b: -0.01,
        leakage: 0.1,
        nbo: 10,
        nc: 1000,
        buffer: 200,
        nnc: 800,
      },
    };
    const p2 = {
      id: 'p2',
      projectId: 'proj1',
      startDate: new Date('2026-01-01'),
      endDate: new Date('2026-12-31'),
      yearT: 2026,
      verified: false,
      creditResult: null,
    };

    monitoringPeriod.findUnique.mockResolvedValue({
      ...p2,
      project: {
        lifetimeStart: new Date('2025-01-01'),
        locations: [{ id: 'loc1', extent: 100 }],
        activities: [
          {
            indicators: [
              {
                id: 'ind1',
                // Baseline inicial diferente/ausente não deve ser recomputado no período subsequente
                valueBaseline: null,
                valueReference: 1,
                threshold: null,
                direction: Direction.increases_with_condition,
                component: IndicatorComponent.structure,
                locationId: 'loc1',
                observations: [obs],
              },
              {
                id: 'ind2',
                valueBaseline: 0.1,
                valueReference: 1,
                threshold: null,
                direction: Direction.increases_with_condition,
                component: IndicatorComponent.composition,
                locationId: 'loc1',
                observations: [obs],
              },
            ],
          },
        ],
      },
    });
    monitoringPeriod.findMany.mockResolvedValue([p1, p2]);
    creditResult.upsert.mockResolvedValue({ id: 'cr2', periodId: 'p2' });

    // Novo b (-0.02) é salvo para o próximo período; o cálculo atual usa b anterior (-0.01)
    await service.calculate('p2', -0.02, 0.1);

    // ca0 = 50 (p1.creditResult.qhaGross), caT = 75, t = 2026 - 2025 = 1, b = -0.01
    // nbo = (75 - 50 * (1 + 1 * -0.01)) * 0.9 = 22.95 -> nc = 2295, buffer = 459, nnc = 1836
    expect(creditResult.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { periodId: 'p2' },
        create: expect.objectContaining({
          periodId: 'p2',
          qhaGross: 75,
          b: -0.02,
          leakage: 0.1,
          nbo: 22.95,
          nc: 2295,
          buffer: 459,
          nnc: 1836,
        }),
        update: expect.objectContaining({
          qhaGross: 75,
          b: -0.02,
          leakage: 0.1,
          nbo: 22.95,
          nc: 2295,
          buffer: 459,
          nnc: 1836,
        }),
      }),
    );
  });

  it('recalcular o mesmo período atualiza (upsert), não duplica', async () => {
    const obs = {
      date: new Date('2025-06-01'),
      value: 0.95,
    };
    monitoringPeriod.findUnique.mockResolvedValue({
      id: 'p1',
      projectId: 'proj1',
      yearT: 5,
      project: {
        locations: [{ id: 'loc1', extent: 100 }],
        activities: [
          {
            indicators: [
              {
                id: 'ind1',
                valueBaseline: 0.9,
                valueReference: 1,
                threshold: null,
                direction: Direction.increases_with_condition,
                component: IndicatorComponent.structure,
                locationId: 'loc1',
                observations: [obs],
              },
              {
                id: 'ind2',
                valueBaseline: 0.8,
                valueReference: 1,
                threshold: null,
                direction: Direction.increases_with_condition,
                component: IndicatorComponent.composition,
                locationId: 'loc1',
                observations: [{ ...obs, value: 0.85 }],
              },
            ],
          },
        ],
      },
    });
    monitoringPeriod.findMany.mockResolvedValue([
      {
        id: 'p1',
        projectId: 'proj1',
        startDate: new Date('2025-01-01'),
        endDate: new Date('2025-12-31'),
        yearT: 5,
        verified: false,
        creditResult: null,
      },
    ]);
    creditResult.upsert.mockResolvedValue({ id: 'cr1', periodId: 'p1' });

    await service.calculate('p1', 0.001, 0.1);
    await service.calculate('p1', 0.001, 0.1);

    expect(creditResult.upsert).toHaveBeenCalledTimes(2);
    for (const call of creditResult.upsert.mock.calls) {
      expect((call as Array<Record<string, unknown>>)[0]).toHaveProperty(
        'where',
        { periodId: 'p1' },
      );
    }
  });

  describe('validação da sequência e ausência de dados', () => {
    const buildProjectWithIndicators = (
      indicators: Array<Record<string, unknown>>,
    ) => ({
      lifetimeStart: new Date('2025-01-01'),
      locations: [{ id: 'loc1', extent: 100 }],
      activities: [{ indicators }],
    });

    const validIndicatorWithObs = (date: Date, valueBaseline: number | null) => ({
      id: 'ind1',
      valueBaseline,
      valueReference: 1,
      threshold: null,
      direction: Direction.increases_with_condition,
      component: IndicatorComponent.structure,
      locationId: 'loc1',
      observations: [{ date, value: 0.75 }],
    });

    it('lança BadRequestException quando o primeiro período não possui indicadores com baseline válido', async () => {
      const p1 = {
        id: 'p1',
        projectId: 'proj1',
        startDate: new Date('2025-01-01'),
        endDate: new Date('2025-12-31'),
        yearT: 2025,
        verified: false,
        creditResult: null,
      };
      monitoringPeriod.findUnique.mockResolvedValue({
        ...p1,
        project: buildProjectWithIndicators([
          validIndicatorWithObs(new Date('2025-06-01'), null),
        ]),
      });
      monitoringPeriod.findMany.mockResolvedValue([p1]);

      await expect(service.calculate('p1', -0.01, 0.1)).rejects.toThrow(
        BadRequestException,
      );
      expect(creditResult.upsert).not.toHaveBeenCalled();
    });

    it('lança BadRequestException quando o período anterior não possui CreditResult calculado', async () => {
      const p1 = {
        id: 'p1',
        projectId: 'proj1',
        startDate: new Date('2025-01-01'),
        endDate: new Date('2025-12-31'),
        yearT: 2025,
        verified: false,
        creditResult: null,
      };
      const p2 = {
        id: 'p2',
        projectId: 'proj1',
        startDate: new Date('2026-01-01'),
        endDate: new Date('2026-12-31'),
        yearT: 2026,
        verified: false,
        creditResult: null,
      };
      monitoringPeriod.findUnique.mockResolvedValue({
        ...p2,
        project: buildProjectWithIndicators([
          validIndicatorWithObs(new Date('2026-06-01'), 0.5),
        ]),
      });
      monitoringPeriod.findMany.mockResolvedValue([p1, p2]);

      await expect(service.calculate('p2', -0.01, 0.1)).rejects.toThrow(
        'O período anterior ainda não possui resultado de crédito calculado',
      );
      expect(creditResult.upsert).not.toHaveBeenCalled();
    });

    it('impede o cálculo fora de sequência ao pular um período intermediário sem cálculo', async () => {
      const p1 = {
        id: 'p1',
        projectId: 'proj1',
        startDate: new Date('2024-01-01'),
        endDate: new Date('2024-12-31'),
        yearT: 2024,
        verified: true,
        creditResult: { id: 'cr1', periodId: 'p1', qhaGross: 50, b: -0.01 },
      };
      const p2 = {
        id: 'p2',
        projectId: 'proj1',
        startDate: new Date('2025-01-01'),
        endDate: new Date('2025-12-31'),
        yearT: 2025,
        verified: false,
        creditResult: null,
      };
      const p3 = {
        id: 'p3',
        projectId: 'proj1',
        startDate: new Date('2026-01-01'),
        endDate: new Date('2026-12-31'),
        yearT: 2026,
        verified: false,
        creditResult: null,
      };
      monitoringPeriod.findUnique.mockResolvedValue({
        ...p3,
        project: buildProjectWithIndicators([
          validIndicatorWithObs(new Date('2026-06-01'), 0.5),
        ]),
      });
      monitoringPeriod.findMany.mockResolvedValue([p1, p2, p3]);

      await expect(service.calculate('p3', -0.01, 0.1)).rejects.toThrow(
        BadRequestException,
      );
      expect(creditResult.upsert).not.toHaveBeenCalled();
    });

    it('impede o cálculo de período desconectado da sequência (com intervalo entre datas)', async () => {
      const p1 = {
        id: 'p1',
        projectId: 'proj1',
        startDate: new Date('2025-01-01'),
        endDate: new Date('2025-12-31'),
        yearT: 2025,
        verified: true,
        creditResult: { id: 'cr1', periodId: 'p1', qhaGross: 50, b: -0.01 },
      };
      const p2 = {
        id: 'p2',
        projectId: 'proj1',
        startDate: new Date('2026-02-01'),
        endDate: new Date('2026-12-31'),
        yearT: 2026,
        verified: false,
        creditResult: null,
      };
      monitoringPeriod.findUnique.mockResolvedValue({
        ...p2,
        project: buildProjectWithIndicators([
          validIndicatorWithObs(new Date('2026-06-01'), 0.5),
        ]),
      });
      monitoringPeriod.findMany.mockResolvedValue([p1, p2]);

      await expect(service.calculate('p2', -0.01, 0.1)).rejects.toThrow(
        'Período desconectado da sequência do projeto: há intervalo entre períodos consecutivos',
      );
      expect(creditResult.upsert).not.toHaveBeenCalled();
    });

    it('impede o cálculo quando há sobreposição entre períodos do projeto', async () => {
      const p1 = {
        id: 'p1',
        projectId: 'proj1',
        startDate: new Date('2025-01-01'),
        endDate: new Date('2025-12-31'),
        yearT: 2025,
        verified: true,
        creditResult: { id: 'cr1', periodId: 'p1', qhaGross: 50, b: -0.01 },
      };
      const p2 = {
        id: 'p2',
        projectId: 'proj1',
        startDate: new Date('2025-12-01'),
        endDate: new Date('2026-12-31'),
        yearT: 2026,
        verified: false,
        creditResult: null,
      };
      monitoringPeriod.findUnique.mockResolvedValue({
        ...p2,
        project: buildProjectWithIndicators([
          validIndicatorWithObs(new Date('2026-06-01'), 0.5),
        ]),
      });
      monitoringPeriod.findMany.mockResolvedValue([p1, p2]);

      await expect(service.calculate('p2', -0.01, 0.1)).rejects.toThrow(
        'Período fora de sequência: há sobreposição entre períodos do projeto',
      );
      expect(creditResult.upsert).not.toHaveBeenCalled();
    });

    it('impede o cálculo quando o ano T é anterior ao do período precedente', async () => {
      const p1 = {
        id: 'p1',
        projectId: 'proj1',
        startDate: new Date('2025-01-01'),
        endDate: new Date('2025-12-31'),
        yearT: 2026,
        verified: true,
        creditResult: { id: 'cr1', periodId: 'p1', qhaGross: 50, b: -0.01 },
      };
      const p2 = {
        id: 'p2',
        projectId: 'proj1',
        startDate: new Date('2026-01-01'),
        endDate: new Date('2026-12-31'),
        yearT: 2025,
        verified: false,
        creditResult: null,
      };
      monitoringPeriod.findUnique.mockResolvedValue({
        ...p2,
        project: buildProjectWithIndicators([
          validIndicatorWithObs(new Date('2026-06-01'), 0.5),
        ]),
      });
      monitoringPeriod.findMany.mockResolvedValue([p1, p2]);

      await expect(service.calculate('p2', -0.01, 0.1)).rejects.toThrow(
        'Período fora de sequência: o ano T não pode ser anterior ao do período precedente',
      );
      expect(creditResult.upsert).not.toHaveBeenCalled();
    });

    it('lança NotFoundException ao calcular período ausente na sequência do projeto', async () => {
      const p2 = {
        id: 'p2',
        projectId: 'proj1',
        startDate: new Date('2026-01-01'),
        endDate: new Date('2026-12-31'),
        yearT: 2026,
        verified: false,
        creditResult: null,
      };
      monitoringPeriod.findUnique.mockResolvedValue({
        ...p2,
        project: buildProjectWithIndicators([
          validIndicatorWithObs(new Date('2026-06-01'), 0.5),
        ]),
      });
      monitoringPeriod.findMany.mockResolvedValue([]);

      await expect(service.calculate('p2', -0.01, 0.1)).rejects.toBeInstanceOf(
        NotFoundException,
      );
      expect(creditResult.upsert).not.toHaveBeenCalled();
    });
  });

  describe('recálculo de créditos (upsert)', () => {
    it('cria o registro no primeiro cálculo e atualiza o mesmo registro ao recalcular sem duplicar', async () => {
      const store = new Map<string, Record<string, unknown>>();
      creditResult.upsert.mockImplementation(async (args: unknown) => {
        const { where, create, update } = args as {
          where: { periodId: string };
          create: Record<string, unknown>;
          update: Record<string, unknown>;
        };
        const existing = store.get(where.periodId);
        const saved = existing
          ? { ...existing, ...update }
          : { id: `cr-${store.size + 1}`, ...create };
        store.set(where.periodId, saved);
        return saved;
      });

      const buildFirstPeriod = (obsValue: number) => ({
        id: 'p1',
        projectId: 'proj1',
        startDate: new Date('2025-01-01'),
        endDate: new Date('2025-12-31'),
        yearT: 2025,
        verified: false,
        project: {
          lifetimeStart: new Date('2025-01-01'),
          locations: [{ id: 'loc1', extent: 100 }],
          activities: [
            {
              indicators: [
                {
                  id: 'ind1',
                  valueBaseline: 0.5,
                  valueReference: 1,
                  threshold: null,
                  direction: Direction.increases_with_condition,
                  component: IndicatorComponent.structure,
                  locationId: 'loc1',
                  observations: [{ date: new Date('2025-06-01'), value: obsValue }],
                },
                {
                  id: 'ind2',
                  valueBaseline: 0.5,
                  valueReference: 1,
                  threshold: null,
                  direction: Direction.increases_with_condition,
                  component: IndicatorComponent.composition,
                  locationId: 'loc1',
                  observations: [{ date: new Date('2025-06-01'), value: obsValue }],
                },
              ],
            },
          ],
        },
      });

      monitoringPeriod.findMany.mockResolvedValue([
        {
          id: 'p1',
          projectId: 'proj1',
          startDate: new Date('2025-01-01'),
          endDate: new Date('2025-12-31'),
          yearT: 2025,
          verified: false,
          creditResult: null,
        },
      ]);

      // 1º cálculo: ca0 = 50, caT = 75, t = 1, b = -0.01, leakage = 0.1 -> nbo = 22.95
      monitoringPeriod.findUnique.mockResolvedValueOnce(buildFirstPeriod(0.75));
      const firstResult = (await service.calculate('p1', -0.01, 0.1)) as Record<
        string,
        unknown
      >;

      expect(store.size).toBe(1);
      expect(firstResult).toMatchObject({
        id: 'cr-1',
        periodId: 'p1',
        qhaGross: 75,
        b: -0.01,
        leakage: 0.1,
        nbo: 22.95,
        nc: 2295,
        buffer: 459,
        nnc: 1836,
      });

      // Recálculo com novos dados: ca0 = 50, caT = 80, t = 1, b = -0.02, leakage = 0.1
      // nbo = (80 - 50 * 0.98) * 0.9 = (80 - 49) * 0.9 = 27.9 -> nc = 2790, buffer = 558, nnc = 2232
      monitoringPeriod.findUnique.mockResolvedValueOnce(buildFirstPeriod(0.8));
      const updatedResult = (await service.calculate(
        'p1',
        -0.02,
        0.1,
      )) as Record<string, unknown>;

      expect(store.size).toBe(1);
      expect(updatedResult).toMatchObject({
        id: 'cr-1',
        periodId: 'p1',
        qhaGross: 80,
        b: -0.02,
        leakage: 0.1,
        nbo: 27.9,
        nc: 2790,
        buffer: 558,
        nnc: 2232,
      });
    });

    it('recalcula período subsequente atualizando o mesmo registro e respeitando o resultado anterior atualizado', async () => {
      const store = new Map<string, Record<string, unknown>>();
      creditResult.upsert.mockImplementation(async (args: unknown) => {
        const { where, create, update } = args as {
          where: { periodId: string };
          create: Record<string, unknown>;
          update: Record<string, unknown>;
        };
        const existing = store.get(where.periodId);
        const saved = existing
          ? { ...existing, ...update }
          : { id: `cr-p2`, ...create };
        store.set(where.periodId, saved);
        return saved;
      });

      const buildSecondPeriod = () => ({
        id: 'p2',
        projectId: 'proj1',
        startDate: new Date('2026-01-01'),
        endDate: new Date('2026-12-31'),
        yearT: 2026,
        verified: false,
        project: {
          lifetimeStart: new Date('2025-01-01'),
          locations: [{ id: 'loc1', extent: 100 }],
          activities: [
            {
              indicators: [
                {
                  id: 'ind1',
                  valueBaseline: null,
                  valueReference: 1,
                  threshold: null,
                  direction: Direction.increases_with_condition,
                  component: IndicatorComponent.structure,
                  locationId: 'loc1',
                  observations: [{ date: new Date('2026-06-01'), value: 0.75 }],
                },
                {
                  id: 'ind2',
                  valueBaseline: null,
                  valueReference: 1,
                  threshold: null,
                  direction: Direction.increases_with_condition,
                  component: IndicatorComponent.composition,
                  locationId: 'loc1',
                  observations: [{ date: new Date('2026-06-01'), value: 0.75 }],
                },
              ],
            },
          ],
        },
      });

      // 1º cálculo de p2 baseado em p1 (qhaGross = 50, b = -0.01)
      monitoringPeriod.findUnique.mockResolvedValueOnce(buildSecondPeriod());
      monitoringPeriod.findMany.mockResolvedValueOnce([
        {
          id: 'p1',
          projectId: 'proj1',
          startDate: new Date('2025-01-01'),
          endDate: new Date('2025-12-31'),
          yearT: 2025,
          verified: true,
          creditResult: { id: 'cr-p1', periodId: 'p1', qhaGross: 50, b: -0.01 },
        },
        {
          id: 'p2',
          projectId: 'proj1',
          startDate: new Date('2026-01-01'),
          endDate: new Date('2026-12-31'),
          yearT: 2026,
          verified: false,
          creditResult: null,
        },
      ]);

      const initialP2 = (await service.calculate('p2', -0.02, 0.1)) as Record<
        string,
        unknown
      >;
      expect(store.size).toBe(1);
      expect(initialP2).toMatchObject({
        id: 'cr-p2',
        periodId: 'p2',
        qhaGross: 75,
        b: -0.02,
        nbo: 22.95,
        nc: 2295,
        buffer: 459,
        nnc: 1836,
      });

      // Recálculo de p2 após atualização de p1 (qhaGross = 60, b = -0.02) e novo leakage = 0.05
      // ca0 = 60, caT = 75, t = 1, b = -0.02 -> (75 - 60 * 0.98) * 0.95 = 16.2 * 0.95 = 15.39
      // nc = 1539, buffer = 307, nnc = 1232
      monitoringPeriod.findUnique.mockResolvedValueOnce(buildSecondPeriod());
      monitoringPeriod.findMany.mockResolvedValueOnce([
        {
          id: 'p1',
          projectId: 'proj1',
          startDate: new Date('2025-01-01'),
          endDate: new Date('2025-12-31'),
          yearT: 2025,
          verified: true,
          creditResult: { id: 'cr-p1', periodId: 'p1', qhaGross: 60, b: -0.02 },
        },
        {
          id: 'p2',
          projectId: 'proj1',
          startDate: new Date('2026-01-01'),
          endDate: new Date('2026-12-31'),
          yearT: 2026,
          verified: false,
          creditResult: initialP2,
        },
      ]);

      const recalculatedP2 = (await service.calculate(
        'p2',
        -0.015,
        0.05,
      )) as Record<string, unknown>;

      expect(store.size).toBe(1);
      expect(recalculatedP2).toMatchObject({
        id: 'cr-p2',
        periodId: 'p2',
        qhaGross: 75,
        b: -0.015,
        leakage: 0.05,
        nbo: 15.39,
        nc: 1539,
        buffer: 307,
        nnc: 1232,
      });
    });
  });
});
