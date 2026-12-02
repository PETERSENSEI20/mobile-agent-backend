import { randomUUID } from 'node:crypto';
import { hash } from 'bcryptjs';
import { Repository } from 'typeorm';
import { User } from '../../users/entities/user.entity';
import { UserRole } from '../../users/enums/user-role.enum';
import { DEFAULT_COUNTRY_NUMBER_PREFIX, DEFAULT_USER_PASSWORD } from '../../common/constants/credentials';

export async function seedSuperAdmin(users: Repository<User>): Promise<void> {
  const email = 'superadmin@gmail.com';
  const phoneNumber = '999999999';
  // Ignore conflicts so rerunning the seed never resets an existing password.
  await users.createQueryBuilder().insert().into(User).values({
    id: randomUUID(),
    name: 'Super Admin',
    email,
    phoneNumber,
    countryNumberPrefix: DEFAULT_COUNTRY_NUMBER_PREFIX,
    password: await hash(DEFAULT_USER_PASSWORD, 12),
    role: UserRole.SuperAdmin,
  }).orIgnore().execute();
  const user = await users.findOneBy({ email });
  if (!user || user.phoneNumber !== phoneNumber || user.role !== UserRole.SuperAdmin || user.countryNumberPrefix !== DEFAULT_COUNTRY_NUMBER_PREFIX) {
    throw new Error('SuperAdmin seed conflicts with an existing email or phone number; no existing user was changed');
  }
}
