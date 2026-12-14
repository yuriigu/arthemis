import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Direction, IndicatorComponent } from '@arthemis/database';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateMonitoringPeriodDto } from './dto/create-monitoring-period.dto';

interface VerifiableIndicator {
  id: string;
  component: IndicatorComponent | null;
  direction: Direction | null;
  valueReference: number | null;
  threshold: number | null;
  activity?: { projectId: string } | null;
}

interface VerifiableObservation {
  value: number | null;
  date: Date | null;
  deletedAt?: Date | null;
  indicator: VerifiableIndicator | null;
}

@Injectable()
export class MonitoringPeriodsService {
  constructor(private readonly prisma: PrismaService) {}

  async findByProject(projectId: string): Promise<unknown> {
    return this.prisma.monitoringPeriod.findMany({
      where: { projectId },
      orderBy: { startDate: 'asc' },
      include: { creditResult: true },
    });
  }
  async create(dto: CreateMonitoringPeriodDto) {
    const start = new Date(dto.startDate);
    const end = new Date(dto.endDate);
    if (end < start) {
      throw new BadRequestException('A data final deve ser posterior à inicial');
    }

    await this.assertFits(dto.projectId, start, end);

    return this.prisma.monitoringPeriod.create({
      data: {
        projectId: dto.projectId,
        startDate: start,
        endDate: end,
        yearT: dto.yearT,
      },
    });
  }

  async verify(id: string) {
    const period = await this.prisma.monitoringPeriod.findUnique({
      where: { id },
      include: {
        observations: {
          where: { deletedAt: null },
          include: {
            indicator: {
              include: {
                activity: {
                  select: { projectId: true },
                },
              },
            },
          },
        },
        project: {
          include: {
            activities: {
              include: {
                indicators: true,
              },
            },
          },
        },
      },
    });
    if (!period) throw new NotFoundException('Período não encontrado');

    this.assertCanVerify(period);

    return this.prisma.monitoringPeriod.update({
      where: { id },
      data: { verified: true },
    });
  }

  /**
   * Valida se o período possui observações válidas e cobertura dos indicadores
   * selecionados do projeto antes de permitir a verificação (Nature Framework
   * v1.0, seções 7.6.3, 8.1.5 e 8.2.1).
   */
  private assertCanVerify(period: {
    projectId: string;
    startDate: Date;
    endDate: Date;
    observations: VerifiableObservation[];
    project?: {
      activities: Array<{
        indicators: VerifiableIndicator[];
      }>;
    } | null;
  }) {
    const projectIndicatorsMap = new Map<string, VerifiableIndicator>();
    for (const activity of period.project?.activities ?? []) {
      for (const indicator of activity.indicators) {
        projectIndicatorsMap.set(indicator.id, indicator);
      }
    }

    const projectIndicators = [...projectIndicatorsMap.values()];
    if (projectIndicators.length === 0) {
      throw new BadRequestException(
        'O projeto não possui indicadores configurados para verificação do período',
      );
    }

    const activeObservations = (period.observations ?? []).filter(
      (obs) => !obs.deletedAt,
    );
    if (activeObservations.length === 0) {
      throw new BadRequestException(
        'O período não possui observações válidas para verificação',
      );
    }

    const startDay = period.startDate.toISOString().slice(0, 10);
    const endDay = period.endDate.toISOString().slice(0, 10);
    const observedIndicatorIds = new Set<string>();

    for (const obs of activeObservations) {
      if (
        obs.value === null ||
        obs.value === undefined ||
        !Number.isFinite(obs.value) ||
        !obs.date
      ) {
        throw new BadRequestException(
          'O período possui observações inválidas: valor e data são obrigatórios',
        );
      }

      const obsDay = obs.date.toISOString().slice(0, 10);
      if (obsDay < startDay || obsDay > endDay) {
        throw new BadRequestException(
          'O período possui observações com data fora do intervalo de monitoramento',
        );
      }

      if (
        !obs.indicator ||
        obs.indicator.activity?.projectId !== period.projectId
      ) {
        throw new BadRequestException(
          'O período possui observações vinculadas a indicadores de outro projeto',
        );
      }

      if (!this.hasRequiredIndicatorParams(obs.indicator)) {
        throw new BadRequestException(
          'O período possui observações em indicadores sem parâmetros obrigatórios para cálculo',
        );
      }

      observedIndicatorIds.add(obs.indicator.id);
    }

    for (const indicator of projectIndicators) {
      if (!this.hasRequiredIndicatorParams(indicator)) {
        throw new BadRequestException(
          'O projeto possui indicadores sem parâmetros obrigatórios para cálculo',
        );
      }

      if (!observedIndicatorIds.has(indicator.id)) {
        throw new BadRequestException(
          'O período não possui observações para todos os indicadores selecionados do projeto',
        );
      }
    }
  }

  private hasRequiredIndicatorParams(indicator: VerifiableIndicator): boolean {
    if (
      !indicator.component ||
      !indicator.direction ||
      indicator.valueReference === null ||
      indicator.valueReference === undefined
    ) {
      return false;
    }

    if (
      indicator.direction === Direction.decreases_with_condition &&
      (indicator.threshold === null || indicator.threshold === undefined)
    ) {
      return false;
    }

    return true;
  }

  private async assertFits(projectId: string, start: Date, end: Date) {
    const periods = await this.prisma.monitoringPeriod.findMany({
      where: { projectId },
      orderBy: { startDate: 'asc' },
    });

    const overlaps = periods.some(
      (period) => start <= period.endDate && end >= period.startDate,
    );
    if (overlaps) {
      throw new BadRequestException('Período sobrepõe outro do mesmo projeto');
    }

    if (periods.length === 0) return;

    const previous = [...periods].reverse().find((period) => period.endDate < start);
    if (previous) {
      const nextDay = new Date(previous.endDate);
      nextDay.setUTCDate(nextDay.getUTCDate() + 1);
      if (start.toISOString().slice(0, 10) !== nextDay.toISOString().slice(0, 10)) {
        throw new BadRequestException('Período precisa continuar o anterior, sem intervalo');
      }
    }
  }
}