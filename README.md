# Mobile Agent Backend

NestJS 11, TypeORM, PostgreSQL, and JWT authentication. Requires Node.js 22.12+ and a PostgreSQL database, which you can create through pgAdmin.

## Setup

1. Run `npm install`.
2. Use the local ignored `.env`. For a fresh checkout, copy `.env.example` to `.env` and replace `JWT_SECRET` with a secret of at least 8 characters.
3. Create a database (for example, `mobile_agent`) in pgAdmin. Set `DB_HOST`, `DB_PORT`, `DB_USERNAME`, `DB_PASSWORD`, and `DB_DATABASE` in `.env` to match your PostgreSQL server.
4. Run `npm run migration:run`.
5. Run `npm run seed` to create the initial superAdmin.
6. Run `npm run start:dev`. The API defaults to `http://localhost:3000/api`.

`DB_SSL=true` enables certificate-verified TLS. Schema synchronization and automatic migrations are disabled; apply migrations explicitly before application startup.

## API

### `POST /api/users`

```json
{
  "name": "Jane Doe",
  "email": "jane@example.com",
  "phoneNumber": "+27 82 123 4567",
  "password": "a-long-password"
}
```

Returns public user fields with UUID, role, and timestamps. Email and phone number are unique. Email is trimmed and lowercased; phone numbers are trimmed and otherwise stored as supplied, with no strict format. Passwords require 8 characters minimum and 72 UTF-8 bytes maximum and are hashed with bcrypt (cost 12).

Public creation always assigns `user`; supplying a `role` field is rejected. The database supports `superAdmin`, `admin`, `agent`, and `user`.

### User CRUD (Bearer token required)

- `GET /api/users`: get all users.
- `GET /api/users?role=agent`: filter by `superAdmin`, `admin`, `agent`, or `user`.
- `GET /api/users/:id`: get one user by UUID.
- `PATCH /api/users/:id`: edit any supplied `name`, `email`, `phoneNumber`, `password`, or `role` fields. Password changes are hashed; omitted fields remain unchanged.
- `DELETE /api/users/:id`: delete a user, returning `204` without a body.

These endpoints require authentication. As requested, role permissions are deferred: currently any authenticated user can read, edit, change roles, or delete users. All responses exclude passwords. A missing user returns `404`, invalid UUID/role returns `400`, and duplicate email/phone on edit returns `409`.

## SuperAdmin seed

Run `npm run seed` after the migration. It creates `Super Admin` with email `superadmin@gmail.com`, phone `0999999999`, password `password123` (stored as a hash), and role `superAdmin`.

The seed can be rerun without duplicating the account or resetting an existing password. If the supplied email or phone belongs to a conflicting account, it fails without changing that account.

### `POST /api/auth/login`

```json
{ "identifier": "jane@example.com", "password": "a-long-password" }
```

`identifier` accepts an email (case-insensitive) or the exact trimmed phone number. Returns `{ "accessToken": "<jwt>", "tokenType": "Bearer", "user": { ... } }`. The user object contains `id`, `name`, `email`, `phoneNumber`, `role`, `createdAt`, and `updatedAt`. Passwords and password hashes are never returned.

### `GET /api/auth/me`

Send `Authorization: Bearer <accessToken>` to retrieve the current user's public fields. Invalid tokens or deleted users receive `401`. Role data is loaded from the database; permissions are not yet enforced.

Invalid credentials return `401`, duplicate email/phone returns `409`, and invalid request bodies return `400`.

JWTs intentionally have no `exp` claim and never expire. Keep `JWT_SECRET` stable across restarts; rotating it invalidates every issued token. Individual token revocation/logout is not implemented.

## Commands and structure

- `npm run build` / `npm run start:prod`: compile and start `dist/main.js`.
- `npm run typecheck` / `npm test`: TypeScript and HTTP authentication checks.
- `npm run seed` / `npm run seed:prod`: create the initial superAdmin using TypeScript/compiled code.
- `npm run migration:run` / `npm run migration:revert`: apply/revert migrations.
- `npm run migration:run:prod` / `npm run migration:revert:prod`: use compiled migrations.
- `npm run migration:generate -- src/database/migrations/YourMigration`: generate against a running database. Register the generated class in `src/database/database-options.ts`.

`src/auth/` contains login, JWT guard, and profile; `src/users/` contains the entity, roles, DTOs, and creation; `src/config/` validates environment variables; `src/database/` contains shared configuration, the CLI data source, and migrations. `test/` contains HTTP integration tests using a mocked repository (no database required).
