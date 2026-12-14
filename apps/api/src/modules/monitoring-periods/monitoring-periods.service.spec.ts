import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Direction, IndicatorComponent } from '@arthemis/database';
import { PrismaService } from '../../prisma/prisma.service';
import { MonitoringPeriodsService } from './monitoring-periods.service';

describe('MonitoringPeriodsService', () => {
  const monitoringPeriod = {
    findMany: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
    findUnique: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
    create: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
    update: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
  };
  const prisma = { monitoringPeriod } as unknown as PrismaService;
  const service = new MonitoringPeriodsService(prisma);

  const validIndicator = {
    id: 'ind1',
    component: IndicatorComponent.structure,
    direction: Direction.increases_with_condition,
    valueReference: 1,
    threshold: null,
    activity: { projectId: 'proj' },
  };

  const buildVerifiablePeriod = (overrides: Record<string, unknown> = {}) => ({
    id: 'p1',
    projectId: 'proj',
    startDate: new Date('2025-01-01'),
    endDate: new Date('2025-12-31'),
    yearT: 2025,
    verified: false,
    observations: [
      {
        value: 0.85,
        date: new Date('2025-06-01'),
        deletedAt: null,
        indicator: validIndicator,
      },
    ],
    project: {
      activities: [{ indicators: [validIndicator] }],
    },
    ...overrides,
  });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('lista períodos do projeto ordenados por data incluindo creditResult', async () => {
    const periods = [
      {
        id: 'p1',
        projectId: 'proj',
        creditResult: { id: 'cr1', periodId: 'p1', qhaGross: 100, nc: 80, buffer: 16, nnc: 64 },
      },
    ];
    monitoringPeriod.findMany.mockResolvedValue(periods);

    const result = await service.findByProject('proj');

    expect(monitoringPeriod.findMany).toHaveBeenCalledWith({
      where: { projectId: 'proj' },
      orderBy: { startDate: 'asc' },
      include: { creditResult: true },
    });
    expect(result).toEqual(periods);
  });

  it('cria o primeiro período do projeto', async () => {
    monitoringPeriod.findMany.mockResolvedValue([]);
    monitoringPeriod.create.mockResolvedValue({ id: 'p1' });

    await service.create({
      projectId: 'proj',
      startDate: '2025-01-01',
      endDate: '2025-12-31',
      yearT: 2025,
    });

    expect(monitoringPeriod.create).toHaveBeenCalled();
  });

  it('recusa período que sobrepõe outro', async () => {
    monitoringPeriod.findMany.mockResolvedValue([
      {
        startDate: new Date('2025-01-01'),
        endDate: new Date('2025-06-30'),
      },
    ]);

    await expect(
      service.create({
        projectId: 'proj',
        startDate: '2025-06-01',
        endDate: '2025-12-31',
        yearT: 2025,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(monitoringPeriod.create).not.toHaveBeenCalled();
  });

  it('recusa intervalo entre o anterior e o novo', async () => {
    monitoringPeriod.findMany.mockResolvedValue([
      {
        startDate: new Date('2025-01-01'),
        endDate: new Date('2025-01-31'),
      },
    ]);

    await expect(
      service.create({
        projectId: 'proj',
        startDate: '2025-03-01',
        endDate: '2025-03-31',
        yearT: 2025,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('marca o período como verificado quando possui observações válidas para os indicadores do projeto', async () => {
    monitoringPeriod.findUnique.mockResolvedValue(buildVerifiablePeriod());
    monitoringPeriod.update.mockResolvedValue({ id: 'p1', verified: true });

    await service.verify('p1');

    expect(monitoringPeriod.update).toHaveBeenCalledWith({
      where: { id: 'p1' },
      data: { verified: true },
    });
  });

  it('retorna 404 ao verificar período inexistente', async () => {
    monitoringPeriod.findUnique.mockResolvedValue(null);

    await expect(service.verify('nao-existe')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('recusa verificar período sem observações válidas', async () => {
    monitoringPeriod.findUnique.mockResolvedValue(
      buildVerifiablePeriod({ observations: [] }),
    );

    await expect(service.verify('p1')).rejects.toThrow(
      'O período não possui observações válidas para verificação',
    );
    expect(monitoringPeriod.update).not.toHaveBeenCalled();
  });

  it('recusa verificar período com observação sem valor ou sem data', async () => {
    monitoringPeriod.findUnique.mockResolvedValue(
      buildVerifiablePeriod({
        observations: [
          {
            value: null,
            date: new Date('2025-06-01'),
            deletedAt: null,
            indicator: validIndicator,
          },
        ],
      }),
    );

    await expect(service.verify('p1')).rejects.toThrow(
      'O período possui observações inválidas: valor e data são obrigatórios',
    );
    expect(monitoringPeriod.update).not.toHaveBeenCalled();
  });

  it('recusa verificar período com observação fora do intervalo de datas', async () => {
    monitoringPeriod.findUnique.mockResolvedValue(
      buildVerifiablePeriod({
        observations: [
          {
            value: 0.85,
            date: new Date('2026-01-15'),
            deletedAt: null,
            indicator: validIndicator,
          },
        ],
      }),
    );

    await expect(service.verify('p1')).rejects.toThrow(
      'O período possui observações com data fora do intervalo de monitoramento',
    );
    expect(monitoringPeriod.update).not.toHaveBeenCalled();
  });

  it('recusa verificar período com observação vinculada a indicador de outro projeto', async () => {
    monitoringPeriod.findUnique.mockResolvedValue(
      buildVerifiablePeriod({
        observations: [
          {
            value: 0.85,
            date: new Date('2025-06-01'),
            deletedAt: null,
            indicator: {
              ...validIndicator,
              activity: { projectId: 'outro-proj' },
            },
          },
        ],
      }),
    );

    await expect(service.verify('p1')).rejects.toThrow(
      'O período possui observações vinculadas a indicadores de outro projeto',
    );
    expect(monitoringPeriod.update).not.toHaveBeenCalled();
  });

  it('recusa verificar período quando indicador decreases_with_condition não possui threshold', async () => {
    const incompleteIndicator = {
      id: 'ind1',
      component: IndicatorComponent.composition,
      direction: Direction.decreases_with_condition,
      valueReference: 0.2,
      threshold: null,
      activity: { projectId: 'proj' },
    };

    monitoringPeriod.findUnique.mockResolvedValue(
      buildVerifiablePeriod({
        observations: [
          {
            value: 0.5,
            date: new Date('2025-06-01'),
            deletedAt: null,
            indicator: incompleteIndicator,
          },
        ],
        project: {
          activities: [{ indicators: [incompleteIndicator] }],
        },
      }),
    );

    await expect(service.verify('p1')).rejects.toThrow(
      'O período possui observações em indicadores sem parâmetros obrigatórios para cálculo',
    );
    expect(monitoringPeriod.update).not.toHaveBeenCalled();
  });

  it('recusa verificar período quando faltam observações para algum indicador selecionado do projeto', async () => {
    const secondIndicator = {
      id: 'ind2',
      component: IndicatorComponent.composition,
      direction: Direction.increases_with_condition,
      valueReference: 1,
      threshold: null,
      activity: { projectId: 'proj' },
    };

    monitoringPeriod.findUnique.mockResolvedValue(
      buildVerifiablePeriod({
        project: {
          activities: [{ indicators: [validIndicator, secondIndicator] }],
        },
      }),
    );

    await expect(service.verify('p1')).rejects.toThrow(
      'O período não possui observações para todos os indicadores selecionados do projeto',
    );
    expect(monitoringPeriod.update).not.toHaveBeenCalled();
  });
});