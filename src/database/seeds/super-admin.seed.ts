import { randomUUID } from 'node:crypto';
import { hash } from 'bcryptjs';
import { Repository } from 'typeorm';
import { User } from '../../users/entities/user.entity';
import { UserRole } from '../../users/enums/user-role.enum';

export async function seedSuperAdmin(users: Repository<User>): Promise<void> {
  const email = 'superadmin@gmail.com';
  const phoneNumber = '0999999999';
  // Ignore conflicts so rerunning the seed never resets an existing password.
  await users.createQueryBuilder().insert().into(User).values({
    id: randomUUID(),
    name: 'Super Admin',
    email,
    phoneNumber,
    password: await hash('password123', 12),
    role: UserRole.SuperAdmin,
  }).orIgnore().execute();
  const user = await users.findOneBy({ email });
  if (!user || user.phoneNumber !== phoneNumber || user.role !== UserRole.SuperAdmin) {
    throw new Error('SuperAdmin seed conflicts with an existing email or phone number; no existing user was changed');
  }
}
