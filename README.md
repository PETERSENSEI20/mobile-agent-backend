# Mobile Agent Backend

NestJS 11, TypeORM, PostgreSQL, and JWT authentication. Requires Node.js 22.12+ and a PostgreSQL database

## Setup

1. Run `npm install`.
2. Use the local ignored `.env`. For a fresh checkout, copy `.env.example` to `.env` and replace `JWT_SECRET` with a secret of at least 8 characters.
3. Create a database (for example, `mobile_agent`) in pgAdmin. Set `DB_HOST`, `DB_PORT`, `DB_USERNAME`, `DB_PASSWORD`, and `DB_DATABASE` in `.env` to match your PostgreSQL server.
4. Run `npm run migration:run`.
5. Run `npm run seed` to create the initial superAdmin.
6. Run `npm run start:dev`. The API defaults to `http://localhost:3000/api`.

Keep this terminal running and start the Flutter frontend in another terminal from `agentMobileMoney`:

```sh
flutter run -d chrome --web-hostname localhost --web-port 8080
```

Development CORS allows `http://localhost:8080`, `http://127.0.0.1:8080`, and `http://testpc.local:8080` by default, including authenticated requests and DELETE. Set `CORS_ORIGINS` to a comma-separated list to change allowed origins. Production has no allowed cross-origin origins unless configured explicitly.

The initial super admin login is `superadmin@gmail.com` or `999999999`, country prefix `+243`, password `000000`. Seeding preserves existing passwords; rerunning it does not restore the default password.

`DB_SSL=true` enables certificate-verified TLS. Schema synchronization and automatic migrations are disabled; apply migrations explicitly before application startup.

## API

### `POST /api/users`

```json
{
  "name": "Jane Doe",
  "phoneNumber": "990512555",
  "role": "user",
  "operatorId": "<operator-uuid>"
}
```

Requires a Bearer token. Every creation request must provide `name`, `phoneNumber`, `role`, and, except for superAdmins, `operatorId`. `email` is optional for all roles and may be omitted or `null`; when supplied, it is trimmed, lowercased, and unique. `countryNumberPrefix` defaults to `+243` and can be supplied as a country calling code such as `+242`.

Phone numbers are stored as exactly nine national digits. `990512555`, `0990512555`, and `+243990512555` normalize to the same phone identity under `+243`. The pair `(countryNumberPrefix, phoneNumber)` is unique. For admins, agents, and clients, the first two national digits must match one of their operator's `specificNumbers`. SuperAdmins are exempt from the operator-prefix requirement and can omit an operator, but still use a nine-digit national number and a country calling code.

Do not include a password in the creation request. The server assigns `000000`, stored as a bcrypt hash (cost 12), for every new user. Passwords used for login, password updates, and transaction confirmation must be strings containing **exactly six digits**, preserving leading zeros. Passwords and hashes are never returned.

To create an admin or agent as superAdmin, supply both `role` and `operatorId`:

```json
{
  "name": "Operator Admin",
  "email": "admin@example.com",
  "phoneNumber": "990512555",
  "countryNumberPrefix": "+243",
  "role": "admin",
  "operatorId": "<operator-uuid>"
}
```

Creation permissions:

- SuperAdmin can create any role, specifying an operator for every non-superAdmin.
- Operator admins can create admins and agents for their own operator. They cannot create clients.
- Agents can create clients (`role: "user"`) for their own operator. They cannot create admins or agents.
- Clients cannot create users. Public registration is unavailable.

`operatorId` is explicit and mandatory for every non-superAdmin creation request, including requests from an operator admin or agent. Choosing another operator returns `403`.

### User CRUD (Bearer token required)

- `GET /api/users`: get all users.
- `GET /api/users?role=agent`: filter by `superAdmin`, `admin`, `agent`, or `user`.
- `GET /api/users/:id`: get one user by UUID.
- `PATCH /api/users/:id`: edit allowed supplied fields such as `name`, optional `email`, `phoneNumber`, `countryNumberPrefix`, or six-digit `password`. Password changes are hashed; omitted fields remain unchanged. `email: null` clears an email.
- `DELETE /api/users/:id`: delete a user, returning `204` without a body.

These endpoints require authentication. SuperAdmin can manage every user; operator admins can manage users within their operator except superAdmins. Agents and clients can edit and delete only their own account; agents can additionally read client identities in their operator. They cannot change role or operator membership. Role changes cannot bypass the creation hierarchy. Admins cannot assign superAdmin or move users between operators. Only superAdmin can reassign operator membership. `operatorId: null` is allowed only for superAdmins. Phone and operator-prefix requirements are checked again on edits.

After logging in with their number and default password, a user can call `PATCH /api/users/<own-id>` with `{ "password": "123456" }` and their JWT to choose another six-digit password. This does not expire existing JWTs; transaction confirmation always checks the current password.

All responses exclude passwords and include `operatorId` (or `null`). A missing user returns `404`, invalid UUID/role returns `400`, forbidden operations return `403`, and duplicate email/phone on edit returns `409`. Users with wallet profiles cannot have their role/operator changed or be deleted (`409`); closing or migrating a financial account will require a dedicated later workflow.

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

`specificNumbers` is a nonempty array of unique two-digit strings. They are matched against the first two digits of each non-superAdmin member's nine-digit national number. Both the API and database enforce the rule. Removing a prefix still used by existing users is rejected with `409`, so an operator edit cannot invalidate registered phone numbers.

The user-provisioning migration normalizes existing DRC/local phone formats and preserves password hashes. It refuses to guess an operator, rewrite an unmatched prefix, or merge duplicate phone identities; invalid/unlinked existing users require a reviewed backfill first. Existing passwords are not silently reset: accounts still using older password formats need an authorized update to six digits. Only newly created users (including a newly seeded superAdmin) receive `000000`.

Operator create/update DTOs accept only the optional `realInitialCash` and `electronicInitialBalance` amounts. Cash uses `cashInUsd`/`cashInCdf`; electronic balance uses `balanceInUsd`/`balanceInCdf`. Supply both currencies when supplying an object. Each group can be initialized independently, exactly once, including an explicit zero. An omitted initial group remains `null`; its actual amounts remain zero until initialization.

The superAdmin may initialize amounts when creating the operator or later through an update. That operator's admin may initialize them through an update. Initialization copies the initial values into `realActualCash` or `electronicActualBalance`. Attempting to set an initial group again returns `409`, even with the same values. Initial values cannot be cleared or changed. Actual amounts are excluded from both DTOs and can be changed only through operations.

Amounts are nonnegative, rounded to two decimals (half away from zero, for example `1.005` becomes `1.01`), and stored as PostgreSQL `numeric(14,2)`. JSON numbers may omit trailing zeros. Operator responses contain linked users without passwords. Transaction history is served separately through the permission-scoped transactions endpoints rather than an empty placeholder or an unrestricted embedded history.

Run `npm run migration:run` before using this module. If existing admin/agent accounts predate operator membership, the new migration stops before changing the schema; provide a custom operator backfill for those accounts rather than silently assigning or deleting them.

The money-adjustments migration preserves existing initial and actual amounts. Existing initial values, including zero, are treated as already initialized because the old schema did not distinguish an omitted value from explicit zero. Existing negative/invalid amounts must be corrected before the migration can run. New operators can defer initialization using the optional DTO fields.

## Operations: money adjustments

Every new adjustment requires a nonblank `reason` (maximum 1000 characters). It is trimmed, saved, and included in the response and relevant dashboard activity. This applies to operator adjustments and agent funding/recalls. Historical adjustments may have `reason: null`; their original reason is not fabricated.

Only superAdmin and operator admins can create or view adjustments. The actor is taken from the authenticated JWT; `userId`, `user`, and before/after amounts are not accepted in request bodies. Responses include the actor's user ID and public user fields without a password.

- `POST /api/operations/money-adjustments`: create and apply an adjustment.
- `GET /api/operations/money-adjustments?operatorId=<uuid>`: list adjustment history. SuperAdmin may filter by operator or omit the filter to view all; admins can only view their own operator.
- `GET /api/operations/money-adjustments/:id`: retrieve an adjustment within the same access scope.

Example request:

```json
{
  "operatorId": "<operator-uuid>",
  "reason": "Opening till reconciliation",
  "target": "realActualCash",
  "adjustmentType": "positive",
  "adjustmentAmount": 100.125,
  "currency": "USD"
}
```

SuperAdmin must specify `operatorId`. For an operator admin, it defaults to their own operator; selecting another operator returns `403`. `target` is `realActualCash` or `electronicActualBalance`; `adjustmentType` is `positive` or `negative`; `currency` is `USD` or `CDF`. The amount is positive and rounded to two decimals, with a minimum rounded value of `0.01`.

Each response contains `id`, `operatorId`, `userId`, `user`, `target`, `adjustmentType`, `adjustmentAmount`, `currency`, `amountBeforeAdjustment`, `amountAfterAdjustment`, and `createdAt`. Only the chosen target and currency are changed; initial amounts stay unchanged. A negative adjustment that would result in less than zero returns `400` without changing money or saving an adjustment. The corresponding initial group must be set first (`409` otherwise).

Balance updates and audit insertion run in one database transaction, locking the operator row so concurrent adjustments and initialization cannot overwrite each other. Arithmetic uses integer cents. History has no edit/delete endpoints; recorded operations prevent deletion of their operator or actor user (`409`) to preserve tracking.

### Agent funding and recalls

The additional adjustment targets are `agentCashBalance` and `agentElectronicBalance`. They require `agentId`, which is the agent's user UUID. The agent must belong to the selected operator. Example:

```json
{
  "agentId": "<agent-user-uuid>",
  "reason": "Electronic float replenishment",
  "target": "agentElectronicBalance",
  "adjustmentType": "positive",
  "adjustmentAmount": 100,
  "currency": "USD"
}
```

The operator admin can omit `operatorId`; superAdmin must supply it. A positive agent adjustment transfers the amount from the matching operator reserve into the agent wallet. A negative adjustment recalls funds into the operator reserve. Cash uses `realActualCash`; electronic money uses `electronicActualBalance`. Currency is unchanged. Both sides are updated in one transaction, with insufficient funds/overflow on either side rejecting the whole operation.

`amountBeforeAdjustment`/`amountAfterAdjustment` describe the agent wallet. `reserveBeforeAdjustment`/`reserveAfterAdjustment` describe the matching operator reserve. Existing operator-only targets remain external adjustments and return `agentId` and reserve fields as `null`. Agent targets require initial operator amounts to have been set. These transfers do not generate fees.

## Agent and operator-client profiles

Agent and client wallets are stored in separate `agents` and `operator_clients` tables, linked one-to-one to users; no wallet balance fields are added to the users entity. An agent profile extends a role `agent` user with:

```json
{
  "agentCashBalance": { "usdBalance": 0, "cdfBalance": 0 },
  "agentElectronicBalance": { "usdBalance": 0, "cdfBalance": 0 }
}
```

An operator-client profile extends a role `user` user with `userBalance: { "usdBalance": 0, "cdfBalance": 0 }`. `cdfBalance` is used consistently for the CDF field.

The migration creates zero-balance profiles for existing eligible users. Database lifecycle triggers automatically create a profile when a user is created/linked with the relevant role and an operator. Continue provisioning users through `POST /api/users` under the existing admin/superAdmin permissions. Ordinary unlinked users, admins, and superAdmins do not receive these profiles.

- `GET /api/agents` and `GET /api/agents/:userId`.
- `GET /api/operator-clients` and `GET /api/operator-clients/:userId`.

SuperAdmin can view all; admins can view profiles in their operator; agents can view their own agent profile and public client details within their operator; clients can view only their own profile. Responses include public user fields; balances are included only for the profile owner and authorized managers. There are no direct wallet edit endpoints. Agents are funded through reserve-transfer adjustments; clients start at zero and receive deposits/transfers.

## Operator settings

- `GET /api/operator-settings/:operatorId`: read settings as a member of the operator or superAdmin.
- `PATCH /api/operator-settings/:operatorId`: update settings as that operator's admin or superAdmin.

Settings are created automatically for every operator, with both `USD` and `CDF` enabled, zero fees, and no exchange rate configured. Cross-currency operations are rejected until a rate is configured. Example update:

```json
{
  "allowedCurrencies": ["USD", "CDF"],
  "exchangeRate": 2500,
  "clientWithdrawFee": 1.5,
  "clientToClientTransactionFee": 2
}
```

`exchangeRate` means **1 USD = X CDF**, allows up to 8 decimal places, and is used by all agents. Fees are percentages, allow up to 4 decimal places, and range from 0 to 100. Deposits always have zero fees. Currency restrictions apply to both electronic and physical cash currencies in transactions.

## Operations: transactions

- `POST /api/operations/transactions`: perform a transaction atomically.
- `GET /api/operations/transactions`: list visible history. Optional filters: `operatorId`, `transactionType`, `limit` (default 50, maximum 100), and `offset`.
- `GET /api/operations/transactions/:id`: retrieve a visible transaction.

Deposit example:

```json
{
  "requestId": "<new-uuid-for-this-transaction>",
  "password": "123456",
  "sendingPersonId": "<agent-user-uuid>",
  "receivingPersonId": "<client-user-uuid>",
  "transactionType": "clientDeposit",
  "transactionAmount": 10,
  "transactionCurrency": "USD",
  "cashCurrency": "CDF"
}
```

All participants must belong to the same operator. `sendingPersonId` must match the authenticated user: an agent initiates a deposit, a client initiates withdrawal, and the sending client initiates a client-to-client transfer. Admins/superAdmins do not initiate transactions on another user's behalf. Participant UUIDs refer to users; their matching profiles are resolved internally.

Every transaction request must include the initiating user's current six-digit `password` alongside their Bearer token. The password is checked against the stored bcrypt hash before any balance changes and before returning a retried transaction. Missing/invalid password fields return `400`; an incorrect six-digit password returns `401`. Confirmation passwords and their hashes are never stored in transaction records or included in responses. No transaction request fingerprint is computed or retained.

`transactionAmount` is the electronic principal. `transactionCurrency` identifies the electronic currency and the currency of the fees. For deposits/withdrawals, optional `cashCurrency` defaults to the electronic currency. The cash principal is converted using the operator rate, excluding fees. Thus with a rate of 2500, a USD 10 deposit requires CDF 25000 physical cash. Clients cannot supply or override fees, rates, cash amounts, actor IDs, or before/after balances. Client-to-client transfers use only `transactionCurrency` and reject `cashCurrency`.

| Type | Electronic movement | Physical cash | Fees |
| --- | --- | --- | --- |
| `clientDeposit` | Agent loses principal; client gains principal | Agent cash increases by converted principal | Zero |
| `clientWithdraw` | Client loses principal + fees; agent gains principal | Agent cash decreases by converted principal | Credited to operator electronic reserve |
| `clientToClientTransaction` | Sender loses principal + fees; recipient gains principal | None | Credited to operator electronic reserve |

Every transaction stores and returns `fees`, `feePercentage`, `feeCurrency`, and `feeRecipient: { type, id }` separately from principal, so commissions remain identifiable even when included in an electronic wallet balance. Deposit `feeRecipient` is `null`. The applied exchange rate and cash amount are saved with the transaction. Fees and converted cash are rounded to two decimal places using integer arithmetic; all affected balances must remain nonnegative and within the supported range. The operator electronic reserve must be initialized before collecting any nonzero fee. All withdrawal and client-transfer fees are credited to the operator electronic reserve in the transaction currency; agents receive only the withdrawal principal.

Use a unique UUID `requestId` for each intended transaction. Retrying the same request with the same sender/key and a valid current password returns the original transaction without moving money again, even if settings have since changed. Saved monetary fields are compared directly; reusing a key with different monetary details returns `409`.

The balance changes and transaction record commit or roll back together. Operator and participant rows are locked in a consistent order to prevent concurrent overspending. History has no edit/delete endpoints. SuperAdmin sees all transactions; admins see their own operator; clients/agents see only transactions they participate in. Full before/after wallet changes are available to managers; participants receive only their own wallet changes. Passwords are excluded from every response.

## SuperAdmin seed

Run `npm run seed` after the migration. It creates `Super Admin` with email `superadmin@gmail.com`, phone `999999999`, country prefix `+243`, default password `000000` (stored as a hash), and role `superAdmin`.

The seed can be rerun without duplicating the account or resetting an existing password. If the supplied email or phone belongs to a conflicting account, it fails without changing that account.

### `POST /api/auth/login`

```json
{ "identifier": "990512555", "password": "000000" }
```

`identifier` accepts the national number, local `0` format, matching international `+` format, or an email when one exists. Optional `countryNumberPrefix` defaults to `+243`; supply it to log in to another country's phone identity. Returns `{ "accessToken": "<jwt>", "tokenType": "Bearer", "user": { ... } }`. The user object includes optional `email` as `null` when absent, plus `phoneNumber`, `countryNumberPrefix`, role, operator membership, and timestamps. Passwords and password hashes are never returned.

### `GET /api/auth/me`

Send `Authorization: Bearer <accessToken>` to retrieve the current user's public fields. Invalid tokens or deleted users receive `401`. Current roles and operator membership are loaded from the database on every authenticated request.

Invalid credentials return `401`, duplicate email/phone returns `409`, and invalid request bodies return `400`.

JWTs intentionally have no `exp` claim and never expire. Keep `JWT_SECRET` stable across restarts; rotating it invalidates every issued token. Individual token revocation/logout is not implemented.

## Commands and structure

- `npm run build` / `npm run start:prod`: compile and start `dist/main.js`.
- `npm run typecheck` / `npm test`: TypeScript and HTTP authentication checks.
- `npm run seed` / `npm run seed:prod`: seed the superAdmin, Airtel/Orange operators, and their users using TypeScript/compiled code.
- `npm run migration:run` / `npm run migration:revert`: apply/revert migrations.
- `npm run migration:run:prod` / `npm run migration:revert:prod`: use compiled migrations.
- `npm run migration:generate -- src/database/migrations/YourMigration`: generate against a running database. Register the generated class in `src/database/database-options.ts`.

`src/agents/` and `src/operator-clients/` contain independent user profiles and wallets. `src/operator-settings/` contains currency/rate/fee configuration. `src/operations/` contains money adjustments and transactions; `src/common/utils/money.ts` handles rounding, integer cents, fee calculation, and conversion.

Run `npm run migration:run` to apply the new schema to your configured database. The wallet migration preserves all existing operator reserves and backfills profiles at zero. Its reversal refuses to discard nonzero wallets or transaction/agent-funding history.

The focused PostgreSQL tests run migrations up/down and exercise four money-flow cases inside a randomly named `codex_wallet_test_*` schema, which is removed afterward. They do not migrate or clear the application's tables. Enable them explicitly in PowerShell:

```powershell
$env:RUN_DB_TESTS = 'true'
npm test -- --runTestsByPath test/transactions.integration.spec.ts --testTimeout=30000
```

Other HTTP tests use mocked repositories and do not require a database.


## Listing filters and read access

Every collection accepts `from`, `to` (inclusive ISO timestamps), `limit` (default 50, maximum 100), and `offset` (default 0). Detail endpoints are filtered by their path UUID; `/auth/me` is always the authenticated user. Singleton operator settings are filtered by the operator UUID in their path.

| Collection | Additional filters |
| --- | --- |
| `/api/users` | `operatorId`, `userId`, `role`, `search` (name, national phone, email) |
| `/api/agents`, `/api/operator-clients` | `operatorId`, `userId`, `search` (name or phone) |
| `/api/operators` | `operatorId`, `country`, `search` (operator name) |
| `/api/operations/money-adjustments` | `operatorId`, `userId` (initiator), `agentId`, `target`, `adjustmentType`, `currency`, `search` (reason) |
| `/api/operations/transactions` | `operatorId`, `transactionType`, `sendingPersonId`, `receivingPersonId`, `currency` |

Filters narrow an authorized scope; they never replace it. SuperAdmins may read all. Admins read only their operator's users, profiles, operators, adjustments, and transactions. Agents read their own profile plus public client details in their operator; clients read only their own profile. Both read only transactions they participate in. They cannot read operator reserve/member endpoints or adjustment history. Their own funding summaries appear on the agent dashboard. Rates/fees for their own operator remain available through operator settings because they concern their transactions.

Transactions expose only `id`, `name`, and `role` for a participant's counterparty, alongside their own full public user data. Other people's email, phone, and wallet changes are excluded. Manager views remain scoped to their operator. Personal transaction filters can select a counterparty only within transactions involving the viewer.

## Dashboards

All dashboard endpoints require a JWT and the matching role:

- `GET /api/dashboards/super-admin`
- `GET /api/dashboards/operator-admin`
- `GET /api/dashboards/agents`
- `GET /api/dashboards/clients`

Shared filters are `from`, `to`, `currency` (`USD` or `CDF`), and `recentLimit` (default 10, maximum 50). The default activity period is the last 30 days; ranges cannot exceed 366 days. SuperAdmins can additionally select `operatorId`; other roles may only specify their own operator. Personal identity is always derived from the JWT. Querying a different role's dashboard returns `403`.

Every dashboard returns `generatedAt`, the enforced `scope`, an explicit activity `period`, and `activity` containing:

- Transaction and adjustment counts for the period.
- Transaction counts, principal amounts, fees, sender fees paid, agent commissions, and operator commissions grouped by type and currency.
- Adjustment counts and amounts grouped by target, direction, and currency.
- Daily transaction/adjustment traffic in UTC, with entries for days having activity.
- Current-week transaction, adjustment, and total operation counts, from Monday 00:00 UTC through now, independently of the selected period.
- A bounded combined list of recent transactions/adjustments, including type, amount, currency, fees, reason (where applicable), and timestamp. IDs link to the permission-scoped detail endpoints.

Role-specific data:

| Dashboard | Additional information |
| --- | --- |
| SuperAdmin | Operator count, user totals by role, every selected operator's initial/current cash and electronic reserves, member counts by role, and aggregate agent/client wallet balances per operator |
| Operator admin | The same management metrics, restricted to their own operator |
| Agent | Their cash/electronic wallets, clients they created (lifetime and selected period), their transactions and funding/recall activity; transaction fees belong to the operator |
| Client | Their wallet, deposit/withdrawal/client-transfer activity, fees paid as sender, and their recent transactions |

Balances/member counts are current snapshots; the date/currency filters apply to activity. USD and CDF are always separate, never added together. Initial unset balances remain null. Each response is read in a repeatable-read transaction so balances and metrics form a consistent snapshot.

User creation now records the authenticated creator server-side. Historical `createdById` and adjustment reasons remain null when unknown. Agent `clientsCreated` counts only attributed clients and explicitly marks legacy attribution as incomplete. The new migration adds these fields without changing existing money amounts.


## Airtel and Orange seeds

`npm run seed` (or `npm run seed:prod` after building) now seeds the superAdmin, both DRC operators, and these accounts. Run migrations first. All new accounts use country prefix `+243`, optional email `null`, and default password `000000` stored as a bcrypt hash.

| Operator | Admins | Agents | Clients |
| --- | --- | --- | --- |
| Airtel | `990000001`, `990000002` | `990000003`, `990000004` | `990000005`, `990000006` |
| Orange | `850000001`, `850000002` | `850000003`, `850000004` | `850000005`, `850000006` |

Each operator starts with **CDF 1,000,000 and USD 100,000 in cash**, and **CDF 1,000,000 and USD 100,000 electronically**. Actual balances initially match initial balances. Agents and clients start at zero; the seed does not perform adjustments or agent funding.

Airtel prefixes are `97`, `98`, `99` ([ARPTC 97/99 allocation](https://www.arptc-solution.cd/license_list/decdocview/18), [ARPTC 98 allocation](https://www.arptc-solution.cd/license_list/decdocview/169)). Orange prefixes are `80`, `84`, `85`, `89` ([Orange documentation](https://www.orange.cd/fr/orange-money/achats-unites.html)). These are stored without the local `0`.

The seed follows creation attribution: superAdmin creates the admins, the first admin creates the agents, and each agent creates one client. Settings and wallet profiles are provisioned by the existing lifecycle triggers.

Seeding is transactional and safe to rerun: it reuses a uniquely matching DRC operator name, preserves existing passwords and actual balances, and does not duplicate matching phone identities. Existing unused initial groups can be initialized; different already-set initial amounts or conflicting account identities cause a rollback instead of being overwritten. Existing additional prefixes are retained.


### Agent client lookup

Agents can list/search all clients in their own operator through `GET /api/operator-clients` or `GET /api/users?role=user`, including clients created by another agent. Existing name/phone search, user/operator filters, dates, and pagination remain available. They can retrieve a client by UUID through either detail endpoint.

These reads expose public client identity/contact fields, never passwords or client wallet balances. Agents still cannot read other staff accounts or other operators' clients, nor edit/delete client accounts. Clients remain restricted to their own profile and balance. Their own agent profile and permitted transaction access remain unchanged.


## Exact phone recipient lookup

`POST /api/operations/transactions/recipient-lookup` requires a Bearer token and accepts `phoneNumber`, `countryNumberPrefix` (default `+243`), and `transactionType`. Supported transaction types are `clientDeposit`, `clientWithdraw`, and `clientToClientTransaction`.

Agents can look up deposit clients; clients can look up withdrawal agents or transfer clients. Only an exact complete phone identity in the authenticated sender’s operator can match. National, local-leading-zero, and matching international formats are normalized. Wrong-role, other-operator, absent, and self recipients return the same `404`. Successful responses contain only `id`, `name`, `role`, `phoneNumber`, and `countryNumberPrefix`. No user directory permissions are changed, and transaction creation rechecks participants and permissions before moving funds.


## Operator fee allocation and historical reallocation

Run `npm run migration:run` before starting this version. The fee-routing migration moves previously paid withdrawal fees from each agent’s electronic wallet into that operator’s electronic reserve, in the original fee currency. It records each transfer, both wallet balances before/after, and the original transaction ID in `transaction_fee_reallocations`. Original transaction amounts and balance-change history are retained; `fee_reallocated_at` records the correction. Receipts return the effective operator `feeRecipient` and expose `originalFeeRecipient` for reallocated history.

The migration runs atomically with wallet writes locked. Insufficient agent funds, uninitialized operator reserves, or overflow abort the whole migration. Re-running migrations does not collect fees twice. Reverting after reallocations or new withdrawals is refused rather than erasing financial history.

Manager dashboard operators include `feesCollected: { USD, CDF }`: cumulative lifetime fees credited to their electronic reserve, including reallocated fees. These totals are independent of activity date/currency filters. The UI labels them **Frais encaissés (cumul)**. They describe collected revenue, not earmarked funds still available after subsequent funding or reserve movements. USD and CDF are never combined.


## Local network access and public health check

The HTTP listener binds explicitly to `0.0.0.0` and retains the configured `PORT` (currently 3000). PostgreSQL host, port, credentials, TLS, and business logic are unchanged; only the API and frontend need LAN access. Hostname/mDNS and firewall setup remain operating-system tasks.

`GET /api/health` is unauthenticated and returns `{ "status": "ok", "service": "mobile-agent-backend" }` with `Cache-Control: no-store`. It is a lightweight liveness check with no database query. The frontend probes once at startup, supporting both ports 3000 and 8000; do not start an extra backend just to satisfy discovery. Explicit frontend `API_BASE_URL` settings remain supported. If an existing `CORS_ORIGINS` is set, add the exact LAN frontend origin to it. Production still defaults to no cross-origin access.

For browser access on other devices, use `agentMobileMoney/scripts/serve-lan.ps1` and open `http://testpc.local:8080`. This serves a self-contained web build without renderer/font CDN dependencies. See the frontend README for APKs, HTTPS deployment, browser session storage, and optional URL overrides.


When the web frontend is opened using this computer’s private LAN IP (for example `http://192.168.1.75:8080`), it discovers the backend at the same host on ports 3000/8000. Development CORS defaults also include exact origins on port 8080 for the server’s own private IPv4 interfaces and hostname. Explicit `CORS_ORIGINS` settings and production disable this automatic addition. If DHCP changes the PC’s IP, restart the backend to refresh its interface list. Opening the public health URL from a phone is still the first connectivity check; CORS does not open firewall ports or start a stopped backend.
