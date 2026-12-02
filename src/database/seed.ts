import dataSource from './data-source';
import { User } from '../users/entities/user.entity';
import { seedSuperAdmin } from './seeds/super-admin.seed';
import { seedOperators } from './seeds/operators.seed';

async function seed(): Promise<void> {
  await dataSource.initialize();
  try {
    await dataSource.transaction(async (manager) => {
      await seedSuperAdmin(manager.getRepository(User));

      const superAdmin = await manager.getRepository(User).findOneByOrFail({ email: 'superadmin@gmail.com' });

      await seedOperators(manager, superAdmin);
    });

    console.log('SuperAdmin, Airtel, Orange, and 12 operator users seeded');
  } finally {
    await dataSource.destroy();
  }
}

void seed().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Seed failed');
  process.exitCode = 1;
});
