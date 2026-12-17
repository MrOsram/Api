# Server-Side Agent Execution

This backend enables autonomous agent execution that continues even when clients are offline.

## Features

- **Independent Execution**: Agent runs execute on the server without client connection
- **Persistence**: Run state persists across server restarts
- **Multiple Providers**: Support for MiaRouter, Coarena, pirouter, and compatible OpenAI endpoints
- **Configuration**: API keys managed via API or environment variables
- **Status Tracking**: Real-time run status and events

## API Endpoints

### Submit a Run
```
POST /v1/runs
Authorization: Bearer <token>
Content-Type: application/json

{
  "projectId": "project-123",
  "objective": "Research and summarize the best practices for React state management",
  "description": "Optional description",
  "instructions": "Focus on useState, useReducer, and context API",
  "constraints": "Keep the response under 500 words",
  "outputFormat": "Provide a clear, structured summary",
  "agent": {
    "name": "Research Agent",
    "role": "research specialist",
    "description": "Conducts thorough research on topics",
    "model": "gpt-4o",
    "providerId": "miarouter"
  }
}
```

Response: `{ id: "run-xyz", status: "queued" }`

### Check Run Status
```
GET /v1/runs/:id
Authorization: Bearer <token>
```

Response includes status, result, events, and timing.

### Server Configuration
```
POST /v1/server/config
Authorization: Bearer <service_token>
Content-Type: application/json

{
  "miarouterApiKey": "sk-...",
  "coarenaApiKey": "sk-...",
  "pirouterApiKey": "pi-..."
}
```

### Health Check
```
GET /health
```

## Deployment

### Environment Variables
- `AROMAN_BACKEND_TOKEN`: Service token for admin access
- `MIAROUTER_API_KEY`: Provider API key (optional, can use /v1/server/config)
- `COARENA_API_KEY`: Provider API key (optional)
- `PORT`: Server port (default: 8787)
- `DATA_DIR`: Data directory for persistence

### Starting the Server
```bash
node server.mjs
# or with environment variables
MIAROUTER_API_KEY=sk-... AROMAN_BACKEND_TOKEN=your-token node server.mjs
```

### Process Management
Use PM2, systemd, or Docker to keep the server running:

```bash
# PM2
pm2 start server.mjs --name aroman-backend

# systemd
# Create a service file...
```

## How It Works

1. Client submits a run objective via POST /v1/runs
2. Server queues the run and starts execution
3. Server calls the configured provider API
4. Results are stored and can be polled
5. Even if client disconnects, execution continues
6. Client can reconnect and check results

## Architecture

```
Client (Phone/Browser)
    |
    | POST /v1/runs (submit objective)
    v
Server (Node.js)
    |
    | Execute run independently
    | Call provider API
    | Store results
    v
Provider (MiaRouter/Coarena/pirouter)
```

## Limitations

- Currently supports single-task runs (will be extended to multi-agent graphs)
- Provider API keys must be configured on the server
- Execution uses server-side provider connections
- No built-in webhook notifications (client must poll)
