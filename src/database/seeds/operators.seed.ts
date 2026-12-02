import { EntityManager } from 'typeorm';

import { Operator } from '../../operators/entities/operator.entity';
import { User } from '../../users/entities/user.entity';
import { UserRole } from '../../users/enums/user-role.enum';
import { UsersService } from '../../users/users.service';

export const SEEDED_OPERATORS = [
  {
    id: '10000000-0000-4000-8000-000000000001',
    name: 'Airtel',
    specificNumbers: ['97', '98', '99'],
    phonePrefix: '99',
  },
  {
    id: '10000000-0000-4000-8000-000000000002',
    name: 'Orange',
    specificNumbers: ['80', '84', '85', '89'],
    phonePrefix: '85',
  },
] as const;

export async function seedOperators(manager: EntityManager, superAdmin: User): Promise<void> {
  if (superAdmin.role !== UserRole.SuperAdmin) {
    throw new Error('Operator seeds require a superAdmin creator');
  }

  // Serialize concurrent seed runs without requiring operator names to be globally unique.
  await manager.query('SELECT pg_advisory_xact_lock($1)', [1796774400]);

  const operators = manager.getRepository(Operator);
  const users = manager.getRepository(User);
  const provisioning = new UsersService(users, operators);

  for (const definition of SEEDED_OPERATORS) {
    const matches = await operators.createQueryBuilder('operator')
      .where('LOWER(operator.name) = :name', { name: definition.name.toLowerCase() })
      .andWhere('operator.country = :country', { country: 'DRC' })
      .setLock('pessimistic_write')
      .getMany();

    if (matches.length > 1) {
      throw new Error(`Multiple DRC operators named ${definition.name}; resolve the ambiguity before seeding`);
    }

    let operator = matches[0];

    if (!operator) {
      await operators.insert({
        id: definition.id,
        name: definition.name,
        country: 'DRC',
        specificNumbers: [...definition.specificNumbers],
        realInitialCashInUsd: 100000,
        realInitialCashInCdf: 1000000,
        realActualCashInUsd: 100000,
        realActualCashInCdf: 1000000,
        electronicInitialBalanceInUsd: 100000,
        electronicInitialBalanceInCdf: 1000000,
        electronicActualBalanceInUsd: 100000,
        electronicActualBalanceInCdf: 1000000,
      });

      operator = await operators.findOneByOrFail({ id: definition.id });
    } else {
      const groups = [
        ['realInitialCashInUsd', 'realInitialCashInCdf', 'realActualCashInUsd', 'realActualCashInCdf'],
        ['electronicInitialBalanceInUsd', 'electronicInitialBalanceInCdf', 'electronicActualBalanceInUsd', 'electronicActualBalanceInCdf'],
      ] as const;

      for (const [initialUsd, initialCdf, actualUsd, actualCdf] of groups) {
        if (operator[initialUsd] === null && operator[initialCdf] === null) {
          operator[initialUsd] = 100000;
          operator[initialCdf] = 1000000;
          operator[actualUsd] = 100000;
          operator[actualCdf] = 1000000;
        } else if (operator[initialUsd] !== 100000 || operator[initialCdf] !== 1000000) {
          throw new Error(`${definition.name} already has different immutable initial balances; existing money was not reset`);
        }
      }

      operator.specificNumbers = [...new Set([...operator.specificNumbers, ...definition.specificNumbers])];

      await operators.save(operator);
    }

    const provision = async (role: UserRole, number: number, creator: User): Promise<User> => {
      const phoneNumber = `${definition.phonePrefix}${String(number).padStart(7, '0')}`;
      const existing = await users.findOneBy({ countryNumberPrefix: '+243', phoneNumber });

      if (existing) {
        if (existing.role !== role || existing.operatorId !== operator.id) {
          throw new Error(`Seed phone ${phoneNumber} belongs to a different role or operator; no account was overwritten`);
        }

        return existing;
      }

      const label = role === UserRole.User ? 'Client' : role === UserRole.Admin ? 'Admin' : 'Agent';
      const ordinal = role === UserRole.Admin ? number : role === UserRole.Agent ? number - 2 : number - 4;
      const created = await provisioning.create({
        name: `${definition.name} ${label} ${ordinal}`,
        phoneNumber,
        role,
        operatorId: operator.id,
      }, creator);

      return users.findOneByOrFail({ id: created.id });
    };

    const firstAdmin = await provision(UserRole.Admin, 1, superAdmin);
    await provision(UserRole.Admin, 2, superAdmin);

    const firstAgent = await provision(UserRole.Agent, 3, firstAdmin);
    const secondAgent = await provision(UserRole.Agent, 4, firstAdmin);

    await provision(UserRole.User, 5, firstAgent);
    await provision(UserRole.User, 6, secondAgent);
  }
}
