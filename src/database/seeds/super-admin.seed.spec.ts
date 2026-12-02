import { compare } from 'bcryptjs';
import { Repository } from 'typeorm';
import { User } from '../../users/entities/user.entity';
import { UserRole } from '../../users/enums/user-role.enum';
import { seedSuperAdmin } from './super-admin.seed';

it('seeds the requested superAdmin with a hashed password and preserves an existing account', async () => {
  let stored: Partial<User> | undefined;
  let values: Partial<User>;
  const query: Record<'insert' | 'into' | 'values' | 'orIgnore' | 'execute', jest.Mock> = {
    insert: jest.fn().mockReturnThis(), into: jest.fn().mockReturnThis(),
    values: jest.fn((value: Partial<User>) => { values = value; return query; }),
    orIgnore: jest.fn().mockReturnThis(),
    execute: jest.fn(async () => { stored ??= values; }),
  };
  const repository = {
    createQueryBuilder: () => query,
    findOneBy: jest.fn(async () => stored),
  };
  const users = repository as unknown as Repository<User>;
  await seedSuperAdmin(users);
  expect(stored).toMatchObject({ email: 'superadmin@gmail.com', phoneNumber: '999999999', countryNumberPrefix: '+243', role: UserRole.SuperAdmin });
  expect(await compare('000000', stored!.password!)).toBe(true);
  const originalPassword = stored!.password;
  await seedSuperAdmin(users);
  expect(stored!.password).toBe(originalPassword);
  stored!.role = UserRole.User;
  await expect(seedSuperAdmin(users)).rejects.toThrow('conflicts');
});
