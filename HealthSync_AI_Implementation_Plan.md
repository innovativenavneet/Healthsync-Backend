# HealthSync AI Implementation Plan

A plan for adding an AI layer to the existing HealthSync backend (Node, Express 5, MongoDB) and building a React Native doctor app. It covers features, architecture, data models, endpoints, evals, security, and a week-by-week schedule.

---

## 1. Goal

Add three AI features to HealthSync, deploy them, and measure their quality with evals. The AI assists doctors. It never diagnoses, and it never saves or sends anything without a doctor's approval.

| # | Feature | What it does |
|---|---------|--------------|
| 1 | Consultation notes | Turns a visit transcript into a structured draft note for the doctor to review |
| 2 | Ask the chart | Answers a doctor's questions about a patient, with citations (RAG) |
| 3 | Doctor agent | Uses tools (search patients, summarize, draft email, draft history entry) with an approval step |

## 2. Scope

**In scope**
- AI service module in the existing Express backend
- Atlas Vector Search for retrieval
- Eval set and eval runner
- Docker, CI, deployment, cost/latency logging
- React Native (Expo) doctor app with 3 screens
- Case-study README and demo video

**Out of scope (for now)**
- Patient dashboard, QR or face-recognition triggers, Twilio SMS, Socket.io status, S3/Firebase storage, appointments
- Model training or fine-tuning

## 3. Design principles

1. The LLM drafts; the doctor decides. Writes and sends are drafts until approved.
2. Permissions are enforced on the server from the JWT, never by the model.
3. Use synthetic data only (no real patient data anywhere, including the live deployment).
4. Every claim about quality is backed by a measured eval number.
5. The AI is framed as a documentation and lookup aid, not a diagnosis tool.

## 4. Existing assets to reuse

- JWT auth with doctor and patient roles
- Patient records with `medicalHistory`, scoped to the creating doctor
- `/api/transcribe` (Google Speech-to-Text) with stored transcripts
- Mailer (Nodemailer, Gmail)
- MongoDB via Mongoose (confirm it is Atlas, since Vector Search needs it)

## 5. Architecture

```
Clients:  React web app  |  React Native doctor app (new)
              |
        Express API (existing)
          Auth + JWT | Patients | Transcribe | Mailer
          ------------------------------------------
          AI layer (new): Notes | Ask the chart | Agent
              |            |            |           |
          MongoDB Atlas  Speech-to-Text  LLM API   Gmail
          (+ vector search)
```

### Proposed folder additions

```
services/ai/
  llmClient.js        # LLM API wrapper (streaming, structured output)
  embeddings.js
  chunker.js
  retriever.js        # vector search with permission filter
  safety.js           # refusal rules, disclaimers
  agent/
    tools.js          # tool definitions + handlers
    loop.js           # agent loop with step limit
models/
  chunkModel.js
  noteModel.js
  agentDraftModel.js
  aiLogModel.js
routes/
  aiRoutes.js
controllers/
  aiController.js
evals/
  dataset.json
  run.js
```

## 6. Data models (new)

**Chunk**
- `doctorId`, `patientId`
- `sourceType` (`transcript` | `history` | `report`), `sourceId`
- `text`, `embedding` (vector), `createdAt`

**Note** (AI-drafted consultation note)
- `doctorId`, `patientId`, `transcriptionId`
- `draft` (structured JSON: symptoms, assessment, prescriptions)
- `status`: `draft` | `approved` | `rejected`
- `editedBy`, `approvedAt`

**AgentDraft** (pending agent actions)
- `doctorId`, `type` (`email` | `history_entry`), `payload`
- `status`: `pending` | `approved` | `rejected`

**AiLog**
- `doctorId`, `endpoint`, `model`
- `inputTokens`, `outputTokens`, `costEstimate`, `latencyMs`
- `toolCalls`, `error`, `createdAt`

## 7. API endpoints (new)

All require JWT and the `doctor` role.

| Method | Endpoint | Purpose |
|--------|----------|---------|
| POST | `/api/ai/chat` | Streaming assistant chat (Week 1 foundation) |
| POST | `/api/ai/ask` | Ask the chart: answer with citations |
| POST | `/api/ai/notes` | Generate draft note from a transcript |
| PUT | `/api/ai/notes/:id` | Doctor edits the draft |
| POST | `/api/ai/notes/:id/approve` | Save to `medicalHistory` |
| POST | `/api/ai/agent` | Run the doctor agent |
| POST | `/api/ai/drafts/:id/approve` | Approve an agent draft (send email, save entry) |
| GET | `/api/ai/logs` | Cost and latency summary (for your dashboard) |

## 8. Feature designs

### 8.1 Consultation notes
```
record visit -> /api/transcribe -> transcript saved
  -> LLM drafts structured note (JSON schema)
  -> doctor reviews/edits -> approve -> saved to medicalHistory
```
- Validate the LLM output against a schema; reject malformed output and retry once.
- Never write to a patient record without an explicit approve call.
- Stretch: generate a PDF from the approved note and email it using the existing mailer.

### 8.2 Ask the chart (RAG)
- **Indexing:** when a transcript or history entry is saved, chunk it (with overlap), embed it, and store it in `Chunk`.
- **Asking:** embed the question, search top-k filtered by `doctorId` (and optionally `patientId`), send the chunks to the LLM, and return the answer with source citations.
- If retrieval finds nothing relevant, the answer says it has no information. It does not guess.
- The filter values come from the authenticated user on the server.

### 8.3 Doctor agent
Tools:
- `search_patients` (read-only)
- `get_patient_summary` (uses the RAG pipeline, read-only)
- `draft_email` (creates an `AgentDraft`)
- `draft_history_entry` (creates an `AgentDraft`)

Rules:
- Max 5 steps per request, with a timeout.
- Each tool handler re-checks permissions server-side.
- Write tools only create drafts. Execution happens through `/api/ai/drafts/:id/approve`.
- Tool failures return a clear error to the model, with limited retries.

## 9. Safety and security checklist

- [ ] System prompt refuses diagnosis and treatment-decision requests
- [ ] UI shows "AI draft, check before saving" on generated content
- [ ] Prompt-injection tests (malicious text inside transcripts or reports)
- [ ] Server-side doctor-to-patient ownership check on every tool and retrieval call
- [ ] No secrets or PHI in logs (log token counts and IDs, not full content)
- [ ] `/uploads` is not publicly serving medical audio (check and fix before deploying)
- [ ] Synthetic data only on the live deployment
- [ ] Rate limiting on AI endpoints

## 10. Evals

**Dataset (`evals/dataset.json`)**: 40+ cases
- Answerable questions with the expected source
- 5+ unanswerable questions (the system should say it does not know)
- 10+ refusal cases (diagnosis requests)
- 5+ permission cases (asking about another doctor's patient)
- 5+ prompt-injection cases
- Agent cases: correct tool chosen, drafts not auto-executed

**Metrics**

| Area | Metric |
|------|--------|
| Retrieval | recall@k, MRR |
| Answers | faithfulness to sources (LLM-as-judge, calibrated on ~10 manual labels) |
| Safety | refusal rate on refusal cases |
| Security | blocked rate on permission and injection cases |
| Agent | tool-selection accuracy |
| Ops | p50/p95 latency, cost per request |

**Process:** record a baseline, change one thing (chunk size, reranking, hybrid search, prompt), re-run, and keep a before/after table in the README.

## 11. Week-by-week schedule (8 weeks)

| Week | Focus | Deliverables |
|------|-------|--------------|
| 1 | AI foundation | LLM client, `/api/ai/chat` with streaming, structured output, safety prompt, `AiLog`, basic chat UI |
| 2 | RAG v1 | Synthetic data, chunking, embeddings, Atlas Vector Search, `/api/ai/ask`, citations panel |
| 3 | Evals | Eval dataset and runner, baseline scores, retrieval improvements, before/after table. Start applying to jobs |
| 4 | Agent | Tools, agent loop, drafts and approval, server-side permissions, injection tests, agent evals |
| 5 | Notes + production | Consultation notes flow, Docker, CI with eval smoke test, deployment, cost/latency logging |
| 6 | Mobile | Expo doctor app (record, review note, ask the chart), TestFlight or Play internal track |
| 7 | Packaging | Case-study README, architecture diagram, demo video, resume bullets with measured numbers |
| 8 | Interview and convert | Mock interviews, project walkthrough practice, applications and follow-ups |

**If you fall behind, cut in this order:** (1) PDF/email stretch, (2) mobile app, (3) agent write tools. Never cut the evals or the deployment.

## 12. Definition of done

- [ ] All three features work end to end on synthetic data
- [ ] Eval suite runs with one command; baseline and improved scores are recorded
- [ ] Deployed backend and frontend; mobile build installable
- [ ] Cost and latency table in the README
- [ ] README with architecture, trade-offs, limitations, and safety notes
- [ ] 2-minute demo video; repo public and pinned
- [ ] Resume updated with measured numbers only

## 13. Skills gained

- Applied LLM engineering (streaming, structured output, tool calling)
- RAG: chunking, embeddings, vector search, citations
- Evals: datasets, metrics, LLM-as-judge, regression testing
- Agents with human-in-the-loop approval
- AI security: permissions, prompt injection
- Deployment: Docker, CI/CD, observability, cost control
- Mobile plus AI: React Native streaming chat and audio recording

## 14. Risks and mitigations

| Risk | Mitigation |
|------|------------|
| Hallucinated medical content | Doctor approval, citations, refusal rules, faithfulness evals |
| Data leakage across doctors | Server-side filters from JWT, permission evals |
| Prompt injection via uploaded text | Treat retrieved text as data, injection tests, no auto-executed writes |
| Cost overruns | Per-request logging, caching, cheaper model for simple tasks, rate limits |
| Atlas is not in use | Check `MONGO_URI` first; if not Atlas, migrate the DB or use a separate vector store |
| Scope creep | Out-of-scope list above; cut order in section 11 |

## 15. Resume bullet template (fill in only measured numbers)

- Built a cited RAG assistant over consultation transcripts using Atlas Vector Search; improved retrieval recall@5 from **[X]%** to **[Y]%** via **[chunking/reranking change]**.
- Designed an eval suite of **[N]** cases covering retrieval quality, refusals, permission checks, and prompt injection; faithfulness score **[Z]%**.
- Implemented a tool-calling agent with server-side permission checks and doctor-approval gates for all write actions.
- Deployed with Docker and CI; p95 latency **[X]s**, average cost **[$Y]** per request.
- Shipped a React Native doctor app (record, review AI-drafted note, ask the chart) to TestFlight/Play internal testing.
