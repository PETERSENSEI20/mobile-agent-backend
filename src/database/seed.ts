import dataSource from './data-source';
import { User } from '../users/entities/user.entity';
import { seedSuperAdmin } from './seeds/super-admin.seed';

async function seed(): Promise<void> {
  await dataSource.initialize();
  try {
    await seedSuperAdmin(dataSource.getRepository(User));
    console.log('SuperAdmin seed complete');
  } finally {
    await dataSource.destroy();
  }
}

void seed().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Seed failed');
  process.exitCode = 1;
});
