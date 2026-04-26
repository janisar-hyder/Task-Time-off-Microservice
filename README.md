# Time-Off Microservice

A production-quality NestJS microservice for managing employee time-off requests, with event-sourcing, optimistic locking, HCM integration, and batch reconciliation.

---

## Architecture Overview

```
Employee / Manager
      │
      ▼
  REST API (NestJS)
      │
      ├── TimeOffService      (submit / reject commands)
      ├── ApprovalSaga        (Try-Confirm/Cancel approval flow)
      ├── BalanceService      (optimistic-lock reservation)
      └── BatchReconciliation (HCM full-snapshot sync)
             │
             ▼
       Event Store (SQLite `events` table)
             │
             ▼
       EventEmitter2 (in-process events)
             │
             ▼
       TimeOffEventHandler → updates Projection table
```

### Key Design Decisions

| Concern | Approach |
|---|---|
| Balance safety | Optimistic locking (`version` column) + HCM re-check before approving |
| Idempotency | `idempotencyKey` on submit; `requestId` as HCM deduct key |
| Eventual consistency | Batch reconciliation auto-rejects oldest pending requests if HCM balance drops |
| Transient HCM failures | Propagated as HTTP 5xx; client can safely retry (HCM deduct is idempotent) |
| HCM dependency | In-memory mock — swap `HcmClientService` for a real HTTP client in production |

---

## Prerequisites

- **Node.js 18+** (tested on v22)
- **npm 9+**

---

## Quick Start

```bash
# 1. Install dependencies
npm install

# 2. Start the development server (hot-reload)
npm run start:dev
```

The service starts at **http://localhost:3000**.  
A `database.sqlite` file is created on first run. The database is automatically seeded with:

- 6 valid leave-type/location combinations  
- 5 employee balance rows (emp1, emp2, emp3)

---

## Running Tests

```bash
# All unit tests
npm test

# With coverage report
npm run test:cov
```

---

## API Reference

### `GET /timeoff/balances?employeeId=emp1`

Returns available leave balances.

```bash
curl "http://localhost:3000/timeoff/balances?employeeId=emp1"
```

**Response:**
```json
[
  {
    "leaveType": "Annual Leave",
    "locationId": "Location1",
    "available": 20,
    "reserved": 0,
    "deductedHcm": 0,
    "totalHcmAvailable": 20,
    "lastSynced": "2025-06-01T10:00:00.000Z"
  }
]
```

---

### `POST /timeoff/requests`

Submit a new time-off request.

```bash
curl -X POST http://localhost:3000/timeoff/requests \
  -H "Content-Type: application/json" \
  -d '{
    "employeeId": "emp1",
    "leaveType": "Annual Leave",
    "locationId": "Location1",
    "fromDate": "2025-08-01",
    "toDate": "2025-08-05",
    "quantity": 5,
    "idempotencyKey": "emp1-annual-2025-08"
  }'
```

**Response (201):**
```json
{
  "id": "uuid-here",
  "status": "PENDING",
  "employeeId": "emp1",
  "quantity": 5,
  ...
}
```

**Error (409):** Insufficient balance or duplicate idempotency key.  
**Error (400):** Invalid leave-type/location combination.

---

### `GET /timeoff/requests?employeeId=emp1&status=PENDING`

List requests with optional filters.

```bash
curl "http://localhost:3000/timeoff/requests?employeeId=emp1&status=PENDING"
```

---

### `PUT /timeoff/requests/:id/approve`

Trigger the approval saga. Manager ID is optional metadata.

```bash
curl -X PUT http://localhost:3000/timeoff/requests/<REQUEST_ID>/approve \
  -H "Content-Type: application/json" \
  -d '{"managerId": "mgr1"}'
```

**Success:** Returns updated projection with `status: "APPROVED"`.  
**Failure:** If HCM balance is insufficient at approval time, status becomes `APPROVAL_FAILED` and reservation is released.

---

### `PUT /timeoff/requests/:id/reject?reason=REASON`

Manually reject a pending request and release its reservation.

```bash
curl -X PUT "http://localhost:3000/timeoff/requests/<REQUEST_ID>/reject?reason=MANAGER_DENIED"
```

---

### `POST /internal/sync/batch`

HCM batch balance snapshot sync. Auto-rejects oldest pending requests if available balance has decreased.

```bash
curl -X POST http://localhost:3000/internal/sync/batch \
  -H "Content-Type: application/json" \
  -d '{
    "items": [
      {
        "employeeId": "emp1",
        "leaveType": "Annual Leave",
        "locationId": "Location1",
        "totalEntitlement": 20,
        "usedInHcm": 3
      }
    ]
  }'
```

**Response:**
```json
{
  "processed": 1,
  "autoRejected": 0,
  "summary": [
    {
      "employeeId": "emp1",
      "leaveType": "Annual Leave",
      "locationId": "Location1",
      "newAvailable": 17,
      "autoRejected": 0
    }
  ]
}
```

---

## Full End-to-End Flow (curl walk-through)

```bash
# 1. Check balance
curl "http://localhost:3000/timeoff/balances?employeeId=emp1"

# 2. Submit a request
curl -X POST http://localhost:3000/timeoff/requests \
  -H "Content-Type: application/json" \
  -d '{"employeeId":"emp1","leaveType":"Annual Leave","locationId":"Location1","fromDate":"2025-09-01","toDate":"2025-09-05","quantity":5,"idempotencyKey":"flow-demo-1"}'

# Save the returned "id" as REQUEST_ID

# 3. Check balance again (reserved increases by 5)
curl "http://localhost:3000/timeoff/balances?employeeId=emp1"

# 4. Approve
curl -X PUT http://localhost:3000/timeoff/requests/$REQUEST_ID/approve \
  -H "Content-Type: application/json" -d '{}'

# 5. Check final balance (deductedHcm increases, reserved decreases)
curl "http://localhost:3000/timeoff/balances?employeeId=emp1"

# 6. Test batch sync that reduces balance and auto-rejects pending
curl -X POST http://localhost:3000/timeoff/requests \
  -H "Content-Type: application/json" \
  -d '{"employeeId":"emp2","leaveType":"Annual Leave","locationId":"Location1","fromDate":"2025-10-01","toDate":"2025-10-10","quantity":12,"idempotencyKey":"flow-demo-2"}'

curl -X POST http://localhost:3000/internal/sync/batch \
  -H "Content-Type: application/json" \
  -d '{"items":[{"employeeId":"emp2","leaveType":"Annual Leave","locationId":"Location1","totalEntitlement":10,"usedInHcm":5}]}'
# → auto-rejects the 12-day request because available = 5 < 12
```

---

## Project Structure

```
src/
├── main.ts                              # Bootstrap
├── app.module.ts                        # Root module + DB seeding
├── config/
│   └── database.config.ts              # SQLite TypeORM options
├── common/
│   ├── filters/global-exception.filter.ts
│   └── interfaces/
│       ├── exceptions.ts               # Domain exceptions
│       └── hcm.interfaces.ts           # HCM data shapes
└── time-off/
    ├── time-off.module.ts
    ├── controllers/
    │   ├── time-off.controller.ts       # Public endpoints
    │   └── internal-sync.controller.ts # Batch sync endpoint
    ├── dto/
    │   ├── submit-request.dto.ts
    │   ├── approve-request.dto.ts
    │   └── batch-sync.dto.ts
    ├── entities/
    │   ├── event.entity.ts             # Event store
    │   ├── time-off-request.projection.ts
    │   ├── employee-balance.entity.ts  # Optimistic lock version
    │   └── valid-combination.entity.ts # Dimension allow-list
    ├── events/                         # Domain event classes (8 total)
    ├── handlers/
    │   └── time-off-event.handler.ts   # Updates projection read model
    ├── services/
    │   ├── time-off.service.ts         # Submit / reject commands
    │   ├── balance.service.ts          # Reserve / release / confirm
    │   ├── approval.saga.ts            # Approval orchestration
    │   ├── batch-reconciliation.service.ts
    │   ├── dimension-validator.ts
    │   └── hcm-client.service.ts       # In-memory HCM mock
    └── tests/
        └── time-off.spec.ts            # Unit tests
```

---

## Configuration

| Setting | Default | Notes |
|---|---|---|
| Port | `3000` | Change in `main.ts` |
| DB file | `./database.sqlite` | Auto-created on start |
| TypeORM synchronize | `true` | Disable in production; use migrations |
| HCM mock data | See `HcmClientService` | Pre-seeded with emp1/emp2/emp3 balances |

---

## Production Considerations

1. **Replace `HcmClientService`** with a real HTTP client using `@nestjs/axios`.
2. **Disable `synchronize: true`** and use TypeORM migrations.
3. **Protect `/internal/sync/batch`** with network policy or API key middleware.
4. **Add retry logic** for transient HCM errors (the idempotent deduct call makes retries safe).
5. **Switch to PostgreSQL** for better concurrency — the optimistic locking pattern works identically.
