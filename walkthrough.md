# Security Summary

**Reviewed Files**: 22
**Issues Resolved**: 6

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Hardcoded Admin Email in Client Bundle | `src/lib/firebase.ts`, `src/components/AdminPipelineModal.tsx` | 24, 39 | The administrator email address was exported from frontend source and bundled into public browser JavaScript. | Medium | Fixed | Removed `ADMIN_EMAIL` from frontend code and UI; pipeline authorization is enforced server-side by Firestore security rules after verified Google Sign-In. |
| Internal Environment Details in Error Responses | `server/emailNotifier.ts`, `server.ts` | 150, 348 | Backend error messages and `/api/health` exposed internal secret variable names (`EMAIL_API_KEY`, `GEMINI_API_KEY`), recipient address metadata, and raw upstream SDK error strings. | Medium | Fixed | Simplified `/api/health` to `{ ok: true }`, sanitized all client-facing HTTP and WebSocket error messages, and kept technical diagnostics exclusively in server logs. |
| Cross-Site WebSocket & API Requests | `server.ts` | 101, 290, 444 | `POST /api/*` routes and the `/live` WebSocket bridge accepted requests from untrusted browser `Origin` headers. | High | Fixed | Added trusted-origin and `Sec-Fetch-Site` enforcement middleware on `/api` mutations and `verifyClient` checks on `/live`. |
| Unvalidated Chat History & Tool Continuations | `server.ts` | 175, 210, 340 | `POST /api/chat` forwarded client-supplied `history` turns and `pendingToolContinuation` objects directly to the model without validating roles, part types, or tool names. | High | Fixed | Added `sanitizeChatHistory` and `sanitizePendingContinuation` to enforce `'user' \| 'model'` roles, allowlisted tool names, text bounds, and sanitized tool response fields. |
| Missing WebSocket Resource Limits & Proxy Trust | `server.ts` | 300, 440 | `express` did not trust reverse-proxy IP headers (`trust proxy`) and `/live` lacked payload caps, per-IP connection limits, message caps, and idle timeouts. | Medium | Fixed | Enabled `app.set('trust proxy', 1)` and enforced `maxPayload: 262144`, max 3 concurrent `/live` sessions per IP, sliding-window connection rate limits, 60-message cap, and 10-minute idle timeout. |
| Missing Browser Security Headers | `server.ts` | 265 | Responses omitted `Content-Security-Policy`, `Permissions-Policy`, and production `Strict-Transport-Security`. | Medium | Fixed | Added `Content-Security-Policy` (supporting Firebase Auth, Google Fonts, and preview iframe compatibility), `Permissions-Policy` (microphone restricted to `self`), and `Strict-Transport-Security` in production. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| API Keys & Email Credentials | `server.ts`, `server/emailNotifier.ts` | `GEMINI_API_KEY`, `EMAIL_API_KEY`, `EMAIL_PROVIDER`, `EMAIL_FROM`, and `ADMIN_EMAIL` are read exclusively via `process.env` on the server and never appear in `src/`, `index.html`, or built `dist/` bundles. |
| Production Bundle Scan | `dist/assets/*`, `dist/index.html` | Verified via production `vite build` and regex inspection that zero private keys, email credentials, internal env var names, or hardcoded admin emails are present in shipped browser assets. |
| Firestore Lead & Feedback Rules | `firestore.rules` | Public visitors can only create validated `leads` (with explicit `contactPermission == true`) and `feedback`; listing, reading, and updating records requires verified admin Google authentication (`isVerifiedAdmin()`). |
| Email Header Injection Protection | `server/emailNotifier.ts` | Visitor fields are stripped of `\r`/`\n` and control characters, HTML-escaped before building email bodies, and validated before contacting the email provider API. |
| Transitive Dependency Audit | `package.json`, `bun.lock` | `bun audit` flagged two advisories in transitive `@grpc/grpc-js@1.9.16` (pulled by `firebase` SDK); browser code does not run a Node gRPC server, and upgrading `firebase` when a patched release is available is recommended (`Needs Follow-Up` for external dependency / key rotation hygiene). |

## PoC Verification

### Cross-Site API & WebSocket Request Blocking
#### Summary
| Field | Value |
|---|---|
| Issue Type | Cross-Site Request & WebSocket Hijacking |
| Impact | High |
| Affected File | `server.ts:101` |
| Test Scenario | Send `POST /api/chat` and `WS /live` upgrade requests with `Origin: https://evil.example` |

#### How It Was Fixed
Added `isTrustedOrigin` to reject `Sec-Fetch-Site: cross-site` and validate browser `Origin` headers against the request host, `APP_URL`, and local development hosts before processing `/api` mutations or upgrading `/live` WebSocket connections.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Requests arrive with `Origin: https://evil.example` at `/api/*` middleware (`server.ts:290`) and `WebSocketServer.verifyClient` (`server.ts:448`) | Enters origin validation |
| 2 | `isTrustedOrigin` (`server.ts:101`) compares `parsedOrigin.host` against `Host` / `X-Forwarded-Host` and `APP_URL` | Mismatch detected |
| 3 | Middleware returns HTTP `403` JSON error; WebSocket `verifyClient` calls `callback(false, 403, 'Forbidden')` | **Handled Safely** |

#### Conclusion
**Fix Verified** - Cross-origin browser scripts cannot invoke backend AI/email endpoints or hijack `/live` WebSocket sessions.

### Spoofed Chat Continuation & Secret Leakage Prevention
#### Summary
| Field | Value |
|---|---|
| Issue Type | Unvalidated Tool Continuation & Verbose Error Leakage |
| Impact | High |
| Affected File | `server.ts:210` |
| Test Scenario | Submit `POST /api/chat` with `pendingToolContinuation: { callId: "1", name: "evil_tool", contents: [{ role: "system", ... }] }` and trigger an upstream error |

#### How It Was Fixed
Added strict schema allowlisting (`sanitizeChatHistory` and `sanitizePendingContinuation`) in `server.ts` and replaced raw upstream/env error messages with generic client responses.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Request enters `POST /api/chat` (`server.ts:310`) | Input parsed safely |
| 2 | `sanitizePendingContinuation` (`server.ts:235`) checks `PERSIST_TOOL_NAMES` and `sanitizeChatHistory` strips non-`user`/`model` turns | Rejects `evil_tool` and `system` role with HTTP `400` |
| 3 | Upstream failures hit `catch` (`server.ts:427`) or `GET /api/health` (`server.ts:300`) | Returns `{ error: "Unable to process chat request right now. Please try again." }` with no secret or env names |

#### Conclusion
**Fix Verified** - Clients cannot inject spoofed roles/tool calls or extract environment configuration through API responses or errors.
