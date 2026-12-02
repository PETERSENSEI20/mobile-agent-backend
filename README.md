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

Public creation defaults to `user`. Creating a privileged or operator-linked user requires a Bearer token. The database supports `superAdmin`, `admin`, `agent`, and `user`.

To create an admin or agent as superAdmin, supply both `role` and `operatorId`:

```json
{
  "name": "Operator Admin",
  "email": "admin@example.com",
  "phoneNumber": "0990512555",
  "password": "password123",
  "role": "admin",
  "operatorId": "<operator-uuid>"
}
```

An operator admin can create admins, agents, and ordinary users for their own operator. Their operator is assigned automatically when omitted; selecting a different operator returns `403`. Agents and ordinary users cannot create admins or agents. Admins and agents must always have an existing operator, enforced by both the API and database constraints. Only superAdmin can create another superAdmin.

### User CRUD (Bearer token required)

- `GET /api/users`: get all users.
- `GET /api/users?role=agent`: filter by `superAdmin`, `admin`, `agent`, or `user`.
- `GET /api/users/:id`: get one user by UUID.
- `PATCH /api/users/:id`: edit any supplied `name`, `email`, `phoneNumber`, `password`, or `role` fields. Password changes are hashed; omitted fields remain unchanged.
- `DELETE /api/users/:id`: delete a user, returning `204` without a body.

These endpoints require authentication. SuperAdmin can manage every user; operator admins can manage users within their operator except superAdmins. Agents and ordinary users can access, edit, and delete only their own account and cannot change role or operator membership. Admins cannot assign superAdmin or move users between operators. Only superAdmin can reassign operator membership. `operatorId: null` is allowed only when the resulting role is neither admin nor agent.

All responses exclude passwords and include `operatorId` (or `null`). A missing user returns `404`, invalid UUID/role returns `400`, forbidden operations return `403`, and duplicate email/phone on edit returns `409`.

## Operators

All endpoints require `Authorization: Bearer <token>`:

- `POST /api/operators`: create an operator (superAdmin only).
- `GET /api/operators`: list operators, including their linked users. SuperAdmins see all; other users see their own operator, or an empty list when unlinked.
- `GET /api/operators/:id`: fetch an operator (superAdmin or a member of that operator).
- `PATCH /api/operators/:id`: superAdmin can modify details; superAdmin or that operator's admin can set previously unset initial amounts.
- `DELETE /api/operators/:id`: delete an operator (superAdmin only), returning `204`. Linked users or recorded operations prevent deletion (`409`).

Example creation body:

```json
{
  "name": "Airtel",
  "country": "DRC",
  "specificNumbers": ["99", "97", "98"],
  "realInitialCash": { "cashInUsd": 100.125, "cashInCdf": 250000 },
  "electronicInitialBalance": { "balanceInUsd": 500, "balanceInCdf": 1000000 }
}
```

`specificNumbers` is a nonempty array of unique two-digit strings, preserving leading zeros. These are operator prefixes for the nine-digit national number, excluding `0` or the country calling code; user phone formats remain unrestricted. No automatic phone/operator assignment or phone-prefix matching is enforced yet.

Operator create/update DTOs accept only the optional `realInitialCash` and `electronicInitialBalance` amounts. Cash uses `cashInUsd`/`cashInCdf`; electronic balance uses `balanceInUsd`/`balanceInCdf`. Supply both currencies when supplying an object. Each group can be initialized independently, exactly once, including an explicit zero. An omitted initial group remains `null`; its actual amounts remain zero until initialization.

The superAdmin may initialize amounts when creating the operator or later through an update. That operator's admin may initialize them through an update. Initialization copies the initial values into `realActualCash` or `electronicActualBalance`. Attempting to set an initial group again returns `409`, even with the same values. Initial values cannot be cleared or changed. Actual amounts are excluded from both DTOs and can be changed only through operations.

Amounts are nonnegative, rounded to two decimals (half away from zero, for example `1.005` becomes `1.01`), and stored as PostgreSQL `numeric(14,2)`. JSON numbers may omit trailing zeros. Operator responses contain linked users without passwords and an empty `transactions` placeholder until the transactions module is implemented.

Run `npm run migration:run` before using this module. If existing admin/agent accounts predate operator membership, the new migration stops before changing the schema; provide a custom operator backfill for those accounts rather than silently assigning or deleting them.

The money-adjustments migration preserves existing initial and actual amounts. Existing initial values, including zero, are treated as already initialized because the old schema did not distinguish an omitted value from explicit zero. Existing negative/invalid amounts must be corrected before the migration can run. New operators can defer initialization using the optional DTO fields.

## Operations: money adjustments

Only superAdmin and operator admins can create or view adjustments. The actor is taken from the authenticated JWT; `userId`, `user`, and before/after amounts are not accepted in request bodies. Responses include the actor's user ID and public user fields without a password.

- `POST /api/operations/money-adjustments`: create and apply an adjustment.
- `GET /api/operations/money-adjustments?operatorId=<uuid>`: list adjustment history. SuperAdmin may filter by operator or omit the filter to view all; admins can only view their own operator.
- `GET /api/operations/money-adjustments/:id`: retrieve an adjustment within the same access scope.

Example request:

```json
{
  "operatorId": "<operator-uuid>",
  "target": "realActualCash",
  "adjustmentType": "positive",
  "adjustmentAmount": 100.125,
  "currency": "USD"
}
```

SuperAdmin must specify `operatorId`. For an operator admin, it defaults to their own operator; selecting another operator returns `403`. `target` is `realActualCash` or `electronicActualBalance`; `adjustmentType` is `positive` or `negative`; `currency` is `USD` or `CDF`. The amount is positive and rounded to two decimals, with a minimum rounded value of `0.01`.

Each response contains `id`, `operatorId`, `userId`, `user`, `target`, `adjustmentType`, `adjustmentAmount`, `currency`, `amountBeforeAdjustment`, `amountAfterAdjustment`, and `createdAt`. Only the chosen target and currency are changed; initial amounts stay unchanged. A negative adjustment that would result in less than zero returns `400` without changing money or saving an adjustment. The corresponding initial group must be set first (`409` otherwise).

Balance updates and audit insertion run in one database transaction, locking the operator row so concurrent adjustments and initialization cannot overwrite each other. Arithmetic uses integer cents. History has no edit/delete endpoints; recorded operations prevent deletion of their operator or actor user (`409`) to preserve tracking.

`src/operations/transactions/` is a placeholder module with no endpoints yet.

## SuperAdmin seed

Run `npm run seed` after the migration. It creates `Super Admin` with email `superadmin@gmail.com`, phone `0999999999`, password `password123` (stored as a hash), and role `superAdmin`.

The seed can be rerun without duplicating the account or resetting an existing password. If the supplied email or phone belongs to a conflicting account, it fails without changing that account.

### `POST /api/auth/login`

```json
{ "identifier": "jane@example.com", "password": "a-long-password" }
```

`identifier` accepts an email (case-insensitive) or the exact trimmed phone number. Returns `{ "accessToken": "<jwt>", "tokenType": "Bearer", "user": { ... } }`. The user object contains `id`, `name`, `email`, `phoneNumber`, `role`, `createdAt`, and `updatedAt`. Passwords and password hashes are never returned.

### `GET /api/auth/me`

Send `Authorization: Bearer <accessToken>` to retrieve the current user's public fields. Invalid tokens or deleted users receive `401`. Current roles and operator membership are loaded from the database on every authenticated request.

Invalid credentials return `401`, duplicate email/phone returns `409`, and invalid request bodies return `400`.

JWTs intentionally have no `exp` claim and never expire. Keep `JWT_SECRET` stable across restarts; rotating it invalidates every issued token. Individual token revocation/logout is not implemented.

## Commands and structure

- `npm run build` / `npm run start:prod`: compile and start `dist/main.js`.
- `npm run typecheck` / `npm test`: TypeScript and HTTP authentication checks.
- `npm run seed` / `npm run seed:prod`: create the initial superAdmin using TypeScript/compiled code.
- `npm run migration:run` / `npm run migration:revert`: apply/revert migrations.
- `npm run migration:run:prod` / `npm run migration:revert:prod`: use compiled migrations.
- `npm run migration:generate -- src/database/migrations/YourMigration`: generate against a running database. Register the generated class in `src/database/database-options.ts`.

`src/auth/` contains login, JWT guards, and profile; `src/users/` contains user CRUD and membership permissions; `src/operators/` contains operator CRUD, set-once initialization, and response mapping; `src/operations/` contains money adjustments and the transactions placeholder; `src/common/utils/money.ts` handles rounding and cents; `src/config/` validates environment variables; `src/database/` contains shared configuration, the CLI data source, seeds, and migrations. `test/` contains HTTP integration tests using mocked repositories (no database required).
