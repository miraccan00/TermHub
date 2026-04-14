# RemoteDesktopSSH - Project Guidelines

## Overview
Open-source web-based SSH connection manager and terminal client.
Free alternative to Remote Desktop Manager. Security-first design.

## Tech Stack
- **Backend:** TypeScript, Node.js 20+, Express, ws (WebSocket), ssh2, better-sqlite3
- **Frontend:** TypeScript, Vite, xterm.js, xterm-addon-fit, xterm-addon-web-links
- **Database:** SQLite (WAL mode, foreign keys)
- **Auth:** bcrypt (cost 12) + express-session
- **Containerization:** Docker + docker-compose

## Project Structure
```
server/          # TypeScript backend
  index.ts       # Entry point
  app.ts         # Express app factory
  config.ts      # Configuration
  crypto.ts      # AES-256-GCM encryption
  db.ts          # SQLite operations
  ssh-handler.ts # WebSocket <-> SSH bridge
  types.ts       # Shared type definitions
  routes/        # Express route handlers
  services/      # Business logic (CSV parsing, etc.)
  middleware/     # Auth middleware
client/          # TypeScript frontend (Vite)
  src/
    main.ts      # App entry, screen management, event binding
    api.ts       # HTTP client + types
    terminal.ts  # xterm.js session management
    icons.ts     # SVG icon constants
    utils.ts     # Helpers (escapeHtml, toast, DOM utils)
    styles/      # CSS
tests/
  unit/          # Pure function tests (crypto, CSV, DB)
  integration/   # HTTP API tests with real server + DB
  helpers.ts     # Shared test utilities
```

## Security Principles
- All SSH credentials encrypted at rest (AES-256-GCM) before SQLite storage
- Session secrets generated randomly on startup if not provided via env
- No plaintext passwords in logs, responses, or list endpoints
- WebSocket connections require valid session authentication
- CSP headers via Helmet
- Rate limiting on auth endpoints (20 req / 15 min)
- Input validation on all API endpoints
- CSV export credentials: opt-in, not default

## Test Guidelines
- Framework: Vitest
- Pattern: **Arrange-Act-Assert (AAA)**
  ```ts
  it('should describe expected behavior', () => {
    // Arrange - set up test data and preconditions
    const input = createTestData();

    // Act - execute the behavior under test
    const result = functionUnderTest(input);

    // Assert - verify the expected outcome
    expect(result).toBe(expectedValue);
  });
  ```
- Unit tests: `tests/unit/*.test.ts` — test pure functions in isolation
- Integration tests: `tests/integration/*.test.ts` — test full HTTP request cycle
- Use descriptive test names that explain the behavior, not the implementation
- No mocking of crypto or security functions
- Each integration test file spins up its own Express server on a random port

## Code Style
- TypeScript strict mode
- ES Modules (import/export)
- Async/await over callbacks
- Early returns for validation
- Types in `server/types.ts`, client types co-located in `client/src/api.ts`

## Running Locally
```bash
# Development (hot-reload)
npm run dev

# Docker
docker-compose up --build
# Open http://localhost:3000
# Default: admin / admin (must change on first login)
```

## Scripts
```bash
npm run dev          # Start server + Vite dev server (hot reload)
npm run build        # Build client + compile server
npm run start        # Run built production server
npm test             # Run all tests
npm run test:unit    # Unit tests only
npm run test:integration  # Integration tests only
npm run lint         # TypeScript type check
```

## API Conventions
- REST endpoints under `/api/`
- WebSocket endpoint: `/ws/ssh?connectionId=N`
- CSV export: `GET /api/csv/export?includeCredentials=true|false`
- CSV import: `POST /api/csv/import` with `{ content: string, skipDuplicates?: boolean }`
- All API responses: `{ success: boolean, data?: T, error?: string }`
- HTTP status codes: 200 OK, 201 Created, 401 Unauthorized, 404 Not Found, 422 Unprocessable
