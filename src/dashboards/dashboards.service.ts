import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';

import { operatorFilter } from '../common/database/list-filters';
import { User } from '../users/entities/user.entity';
import { UserRole } from '../users/enums/user-role.enum';
import { DashboardQueryDto } from './dto/dashboard-query.dto';

@Injectable()
export class DashboardsService {
  constructor(private readonly database: DataSource) {}

  async get(role: UserRole, actor: User, filters: DashboardQueryDto) {
    if (actor.role !== role) {
      throw new ForbiddenException('This dashboard belongs to a different role');
    }

    operatorFilter(actor, filters.operatorId);

    if (role !== UserRole.SuperAdmin && !actor.operatorId) {
      throw new ForbiddenException('An operator membership is required');
    }

    const now = new Date();
    const from = filters.from ? new Date(filters.from) : new Date(now.getTime() - 30 * 86400000);
    const to = filters.to ? new Date(filters.to) : now;

    if (from > to || to.getTime() - from.getTime() > 366 * 86400000) {
      throw new BadRequestException('Dashboard dates must be ordered and span no more than 366 days');
    }

    const week = new Date(now);
    week.setUTCHours(0, 0, 0, 0);
    week.setUTCDate(week.getUTCDate() - (week.getUTCDay() + 6) % 7);

    const manager = [UserRole.SuperAdmin, UserRole.Admin].includes(role);
    const operatorId = role === UserRole.SuperAdmin ? filters.operatorId ?? null : actor.operatorId;
    const personalId = manager ? null : actor.id;
    const parameters = [operatorId, personalId, from, to, filters.currency ?? null];

    return this.database.transaction('REPEATABLE READ', async (database) => {
      const transactionScope = `($1::uuid IS NULL OR operator_id = $1)
        AND ($2::uuid IS NULL OR sending_person_id = $2 OR receiving_person_id = $2)
        AND created_at >= $3 AND created_at <= $4
        AND ($5::adjustment_currency IS NULL OR transaction_currency = $5)`;
      const adjustmentScope = `($1::uuid IS NULL OR operator_id = $1)
        AND ($2::uuid IS NULL OR agent_id = $2)
        AND created_at >= $3 AND created_at <= $4
        AND ($5::adjustment_currency IS NULL OR currency = $5)`;

      const transactions = await database.query(`SELECT transaction_type AS type,
        transaction_currency AS currency, count(*)::int AS count,
        sum(transaction_amount)::float8 AS "principalAmount", sum(fees)::float8 AS fees,
        COALESCE(sum(fees) FILTER (WHERE $2::uuid IS NULL OR sending_person_id = $2), 0)::float8 AS "feesPaid",
        COALESCE(sum(fees) FILTER (WHERE fee_recipient_type = 'agent' AND fee_reallocated_at IS NULL), 0)::float8 AS "agentFees",
        COALESCE(sum(fees) FILTER (WHERE fee_recipient_type = 'operator' OR fee_reallocated_at IS NOT NULL), 0)::float8 AS "operatorFees"
        FROM transactions WHERE ${transactionScope}
        GROUP BY transaction_type, transaction_currency ORDER BY transaction_type, transaction_currency`, parameters);

      const adjustments = await database.query(`SELECT target, adjustment_type AS type, currency,
        count(*)::int AS count, sum(adjustment_amount)::float8 AS amount
        FROM money_adjustments WHERE ${adjustmentScope}
        GROUP BY target, adjustment_type, currency ORDER BY target, adjustment_type, currency`, parameters);

      const traffic = await database.query(`SELECT day, sum(transactions)::int AS transactions,
        sum(adjustments)::int AS adjustments FROM (
          SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day,
            count(*) AS transactions, 0::bigint AS adjustments FROM transactions
            WHERE ${transactionScope} GROUP BY day
          UNION ALL
          SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day,
            0::bigint AS transactions, count(*) AS adjustments FROM money_adjustments
            WHERE ${adjustmentScope} GROUP BY day
        ) traffic GROUP BY day ORDER BY day`, parameters);

      const recent = await database.query(`SELECT * FROM (
        SELECT id, 'transaction' AS kind, transaction_type::text AS type,
          transaction_currency::text AS currency, transaction_amount::float8 AS amount,
          fees::float8 AS fees, NULL::text AS reason, created_at AS "createdAt"
          FROM transactions WHERE ${transactionScope}
        UNION ALL
        SELECT id, 'adjustment' AS kind, target::text || ':' || adjustment_type::text AS type,
          currency::text AS currency, adjustment_amount::float8 AS amount,
          0::float8 AS fees, reason, created_at AS "createdAt"
          FROM money_adjustments WHERE ${adjustmentScope}
        ) operations ORDER BY "createdAt" DESC, id LIMIT $6`, [...parameters, filters.recentLimit]);

      const [weekly] = await database.query(`SELECT count(*)::int AS transactions FROM transactions
        WHERE ($1::uuid IS NULL OR operator_id = $1)
        AND ($2::uuid IS NULL OR sending_person_id = $2 OR receiving_person_id = $2)
        AND created_at >= $3 AND created_at <= $4
        AND ($5::adjustment_currency IS NULL OR transaction_currency = $5)`,
      [operatorId, personalId, week, now, filters.currency ?? null]);

      const [weeklyAdjustments] = await database.query(`SELECT count(*)::int AS adjustments FROM money_adjustments
        WHERE ($1::uuid IS NULL OR operator_id = $1)
        AND ($2::uuid IS NULL OR agent_id = $2)
        AND created_at >= $3 AND created_at <= $4
        AND ($5::adjustment_currency IS NULL OR currency = $5)`,
      [operatorId, personalId, week, now, filters.currency ?? null]);

      const overview = manager
        ? await this.management(database, operatorId)
        : await this.personal(database, actor, from, to);

      return {
        generatedAt: now.toISOString(),
        scope: { role, operatorId, userId: personalId },
        period: { from: from.toISOString(), to: to.toISOString(), timeZone: 'UTC', currency: filters.currency ?? 'all' },
        ...overview,
        activity: {
          transactionCount: transactions.reduce((sum: number, row: { count: number }) => sum + row.count, 0),
          adjustmentCount: adjustments.reduce((sum: number, row: { count: number }) => sum + row.count, 0),
          transactionsByTypeAndCurrency: transactions,
          adjustmentsByTargetAndCurrency: adjustments,
          dailyTraffic: traffic,
          currentWeek: {
            from: week.toISOString(), to: now.toISOString(), timeZone: 'UTC',
            ...weekly, ...weeklyAdjustments,
            operations: weekly.transactions + weeklyAdjustments.adjustments,
          },
          recentOperations: recent,
        },
      };
    });
  }

  private async management(database: EntityManager, operatorId: string | null) {
    const operators = await database.query(`SELECT id, name, country,
      real_initial_cash_usd, real_initial_cash_cdf, real_actual_cash_usd, real_actual_cash_cdf,
      electronic_initial_balance_usd, electronic_initial_balance_cdf,
      electronic_actual_balance_usd, electronic_actual_balance_cdf
      FROM operators WHERE ($1::uuid IS NULL OR id = $1) ORDER BY name, id`, [operatorId]);

    const members = await database.query(`SELECT operator_id AS "operatorId", role,
      count(*)::int AS count FROM users WHERE ($1::uuid IS NULL OR operator_id = $1)
      GROUP BY operator_id, role`, [operatorId]);

    const wallets = await database.query(`SELECT 'agents' AS kind, operator_id AS "operatorId",
      sum(cash_usd)::float8 AS "cashUsd", sum(cash_cdf)::float8 AS "cashCdf",
      sum(electronic_usd)::float8 AS "electronicUsd", sum(electronic_cdf)::float8 AS "electronicCdf"
      FROM agents WHERE ($1::uuid IS NULL OR operator_id = $1) GROUP BY operator_id
      UNION ALL
      SELECT 'clients', operator_id, 0, 0, sum(usd_balance)::float8, sum(cdf_balance)::float8
      FROM operator_clients WHERE ($1::uuid IS NULL OR operator_id = $1) GROUP BY operator_id`, [operatorId]);

    const fees = await database.query(`SELECT operator_id AS "operatorId", transaction_currency AS currency,
      sum(fees)::text AS amount FROM transactions
      WHERE ($1::uuid IS NULL OR operator_id = $1)
      AND (fee_recipient_type = 'operator' OR fee_reallocated_at IS NOT NULL)
      GROUP BY operator_id, transaction_currency`, [operatorId]);

    return {
      operatorCount: operators.length,
      usersByRole: members.reduce((counts: Record<string, number>, member: { role: string; count: number }) => {
        counts[member.role] = (counts[member.role] ?? 0) + member.count;
        return counts;
      }, { superAdmin: 0, admin: 0, agent: 0, user: 0 }),
      operators: operators.map((operator: Record<string, string | null>) => ({
        id: operator.id,
        name: operator.name,
        country: operator.country,
        realInitialCash: this.pair(operator.real_initial_cash_usd, operator.real_initial_cash_cdf),
        realActualCash: this.pair(operator.real_actual_cash_usd, operator.real_actual_cash_cdf),
        electronicInitialBalance: this.pair(operator.electronic_initial_balance_usd, operator.electronic_initial_balance_cdf),
        electronicActualBalance: this.pair(operator.electronic_actual_balance_usd, operator.electronic_actual_balance_cdf),
        feesCollected: this.pair(
          fees.find((fee: { operatorId: string; currency: string }) => fee.operatorId === operator.id && fee.currency === 'USD')?.amount ?? '0',
          fees.find((fee: { operatorId: string; currency: string }) => fee.operatorId === operator.id && fee.currency === 'CDF')?.amount ?? '0',
        ),
        usersByRole: members.filter((member: { operatorId: string }) => member.operatorId === operator.id)
          .reduce((counts: Record<string, number>, member: { role: string; count: number }) => {
            counts[member.role] = member.count;
            return counts;
          }, { superAdmin: 0, admin: 0, agent: 0, user: 0 }),
        walletTotals: wallets.filter((wallet: { operatorId: string }) => wallet.operatorId === operator.id),
      })),
    };
  }

  private async personal(database: EntityManager, actor: User, from: Date, to: Date) {
    if (actor.role === UserRole.Agent) {
      const [wallet] = await database.query(`SELECT cash_usd, cash_cdf, electronic_usd, electronic_cdf
        FROM agents WHERE user_id = $1 AND operator_id = $2`, [actor.id, actor.operatorId]);

      if (!wallet) throw new NotFoundException('Agent profile not found');

      const [clientsCreated] = await database.query(`SELECT count(*)::int AS total,
        count(*) FILTER (WHERE created_at >= $3 AND created_at <= $4)::int AS "duringPeriod"
        FROM users WHERE created_by_id = $1 AND operator_id = $2 AND role = 'user'`, [actor.id, actor.operatorId, from, to]);

      return {
        agentCashBalance: this.pair(wallet.cash_usd, wallet.cash_cdf),
        agentElectronicBalance: this.pair(wallet.electronic_usd, wallet.electronic_cdf),
        clientsCreated: { ...clientsCreated, legacyCreatorsUnknown: true },
      };
    }

    const [wallet] = await database.query(`SELECT usd_balance, cdf_balance FROM operator_clients
      WHERE user_id = $1 AND operator_id = $2`, [actor.id, actor.operatorId]);

    if (!wallet) throw new NotFoundException('Client profile not found');

    return { userBalance: this.pair(wallet.usd_balance, wallet.cdf_balance) };
  }

  private pair(usd: string | number | null, cdf: string | number | null) {
    return { USD: usd === null ? null : Number(usd), CDF: cdf === null ? null : Number(cdf) };
  }
}
