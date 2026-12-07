# Mevro AI – Full AI Agency
<p align="center">
  <img src="main.jpeg" width="100%" alt="Mevro AI Banner">
</p>

> An AI-powered business automation platform combining a conversational voice sales assistant, lead capture, and a live multi-agent meeting workspace.

**Repository:** https://github.com/mruzairkhanba-ai/Uzair-Khan-The-CEO-of-Mevro-Ai-Project

**Team Members:**
- Uzair Khan
- Faruk
- Shah Arif

---

## Table of Contents

1. Project Overview
2. Key Features
3. Business Services
4. AI Meeting Team
5. How It Works
6. Technology Stack
7. System Architecture
8. Backend API Routes
9. Integrations and Database
10. Getting Started
11. Environment Variables
12. Project Structure
13. Security
14. Implementation Notes
15. Available Scripts
16. Team

---

## 1. Project Overview

**Mevro AI – Full AI Agency** is an AI-powered business automation platform designed to help businesses automate repetitive operations, improve productivity, manage customer interactions, and coordinate business workflows through intelligent AI agents.

The project combines two major experiences:

**1. AI Voice Sales Assistant**

An intelligent conversational assistant that introduces Mevro AI services, understands customer requirements, recommends automation solutions, estimates potential time savings, and collects business enquiries.

**2. AI Multi-Agent Meeting System**

A collaborative AI workspace where users can communicate with a central coordinator named Max and delegate tasks to specialised AI agents, including Researcher, Lead Gen, Copywriter, Email Expert, Sales Team, Customer Support, and Analytics.

The application integrates Google's Gemini models through the `@google/genai` SDK. Firebase Authentication and Cloud Firestore support administrator access and lead/feedback storage. An Express backend manages AI interactions, voice communication, meeting operations, and notification endpoints.

The main objective is to reduce repetitive manual work and make business operations more efficient through AI-powered automation.

## 2. Key Features

### AI-Powered Business Website
- Professional Mevro AI landing page.
- Business automation service catalogue.
- Interactive user interface.
- Dedicated voice assistant experience.
- Navigation to the AI meeting workspace.

### Advanced AI Voice Sales Assistant
- Conversational AI-powered customer interaction.
- Gemini Live API integration.
- Real-time voice communication.
- Business requirement collection.
- Service recommendations.
- Project brief generation.
- Estimated automation and time savings.
- Lead collection and human handover.
- Conversation transcript and audio visualisation.

### AI Multi-Agent Meeting System
- Central AI coordinator named Max.
- Multiple specialised AI participants.
- Agent-specific instructions and responsibilities.
- Task delegation and coordination.
- Shared meeting context.
- Live conversation transcript.
- Task status tracking.
- Research and analytical reports.
- Structured findings and data outputs.
- Exportable reports and files.
- Voice interaction with AI participants.

### Lead Management System
- Customer enquiry collection.
- Structured project briefs.
- Firebase Firestore integration.
- Administrator dashboard.
- Google authentication.
- Lead review and status management.
- Customer feedback management.

### Automation Calculator
- Estimated weekly time savings.
- Estimated annual time savings.
- Automation percentage calculations.
- Service-based pricing estimates.

The calculator provides estimates based on user-provided information. Actual results depend on the business workflow and implementation.

## 3. Business Services

The service catalogue includes:

| Service | Description |
|---|---|
| WhatsApp AI Sales Agent | Supports customer enquiries, sales conversations, and lead qualification. |
| AI Appointment Booking Agent | Supports appointment-related workflows. |
| AI Customer Support Agent | Assists with customer questions and support operations. |
| AI Lead Qualification Agent | Collects and organises potential customer information. |
| AI Voice Receptionist | Supports business call conversations and enquiry routing. |
| AI Business Reporting Agent | Supports business reporting and analytical workflows. |
| Custom AI Agents & Workflow Automation | Provides customised AI agents and business automation solutions. |

The configured catalogue price is USD $200 per service. Third-party integration and infrastructure costs may be separate.

## 4. AI Meeting Team

The multi-agent system includes specialised AI participants.

| AI Agent | Responsibility |
|---|---|
| Max | Main AI coordinator, task management, and agent delegation. |
| Researcher | Research, market trends, and competitor analysis. |
| Lead Gen | Prospect research and lead generation. |
| Copywriter | Business writing and marketing content. |
| Content Team | Content planning and strategy. |
| Video Editor | Video scripts, storyboards, and editing guidance. |
| Email Expert | Email drafts and supported email analysis. |
| Sales Team | Sales strategies and prospecting workflows. |
| Customer Support | Customer assistance and support responses. |
| Analytics | Business data analysis and reporting. |

Each agent has a specialised role and instructions that guide its responses and tasks.

The coordinator manages the overall workflow and helps distribute work to the appropriate agents.

## 5. How It Works

### Voice Assistant Workflow

1. A visitor opens the Mevro AI website.
2. The visitor starts a voice conversation.
3. The browser captures microphone input.
4. The frontend establishes a WebSocket connection with the backend.
5. The backend communicates with the Gemini Live API.
6. Gemini processes the conversation and generates responses.
7. The assistant can use declared tools to update project briefs, recommend services, estimate time savings, and collect leads.
8. Validated lead information is stored in Firebase.
9. An email notification is attempted when an email provider is configured.

### Multi-Agent Meeting Workflow

1. The user enters the AI meeting workspace.
2. The user communicates with Max or selects a specialised agent.
3. The frontend sends the task and relevant conversation context to the backend.
4. The backend loads the appropriate agent instructions.
5. Gemini processes the request.
6. The agent generates a response or structured task result.
7. The result is displayed in the meeting workspace.
8. The user can review reports, findings, and generated outputs.
9. Supported external actions require explicit human approval.

### Lead Management Workflow

1. A visitor provides business information.
2. The application validates required information and contact consent.
3. The lead is submitted to the backend.
4. The lead is stored in Firestore.
5. The notification service attempts to send an email.
6. An authorised administrator can review the lead.

## 6. Technology Stack

| Category | Technology |
|---|---|
| Frontend | React 19 |
| Programming Language | TypeScript |
| Build Tool | Vite |
| Styling | Tailwind CSS 4 |
| UI Components | Lucide React |
| Animations | Motion |
| AI Integration | Google Gemini API |
| AI SDK | @google/genai |
| Backend | Node.js and Express |
| Real-Time Communication | WebSocket |
| Voice AI | Gemini Live API |
| Database | Firebase Cloud Firestore |
| Authentication | Firebase Authentication |
| Email Integration | Resend, Brevo, SendGrid |
| Calling Integration | Twilio |
| Package Management | Bun |

## 7. System Architecture

The application follows a frontend/backend architecture.

```mermaid
flowchart TD
    A[User] --> B[Mevro AI Frontend]
    B --> C[Express Backend]

    B <--> D[WebSocket Voice Connection]
    D <--> E[Gemini Live API]

    C --> F[Gemini AI Models]
    C --> G[AI Meeting Coordinator]
    G --> H[Specialised AI Agents]

    B <--> I[Firebase Authentication]
    B <--> J[Cloud Firestore]

    C --> K[Email Notification Service]
    K --> L[Email Provider]

    G --> M[Approved External Actions]
    M --> N[Optional Twilio Integration]
```

The frontend handles user interaction, while the backend manages AI requests, agent instructions, external integrations, and server-side operations.

## 8. Backend API Routes

### Main Application

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/api/health` | Server health check. |
| POST | `/api/chat` | Gemini text conversation and tool handling. |
| POST | `/api/leads/notify` | Lead validation and email notification attempt. |
| WebSocket | `/live` | Gemini Live voice communication bridge. |

### AI Meeting API

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/api/meeting/integrations/status` | Integration status. |
| POST | `/api/meeting/respond` | AI agent responses and task execution. |
| POST | `/api/meeting/actions/send-email` | Approved email sending. |
| POST | `/api/meeting/actions/place-call` | Approved outbound calling. |
| POST | `/api/meeting/tts` | Text-to-speech generation. |
| POST | `/api/meeting/transcribe` | Audio transcription. |

## 9. Integrations and Database

### Google Gemini API

Gemini provides the AI intelligence layer of Mevro AI.

Its capabilities are used for:

- Natural language understanding.
- AI-generated responses.
- Voice conversations.
- Agent-specific instructions.
- Function and tool calling.
- Meeting task processing.
- Research and information processing.
- Speech-related functionality.

The Gemini API is accessed through the server-side integration using the Google GenAI SDK.

### Firebase

Firebase provides:

- Authentication.
- Cloud Firestore database.
- Lead storage.
- Customer feedback storage.
- Administrator data access.

The primary Firestore collections are:

- `leads`
- `feedback`

### Email Integrations

The backend supports email-provider configurations for:

- Resend
- Brevo
- SendGrid

Email notifications depend on valid provider credentials and configuration.

### Twilio Integration

The meeting system supports optional Twilio configuration for approved outbound calling workflows.

External actions require the appropriate configuration and explicit host approval.

## 10. Getting Started

### Prerequisites

Before running the project, install:

- Git
- Bun
- Node.js runtime
- Google Gemini API key
- Firebase project

Optional integrations:

- Resend, Brevo, or SendGrid account.
- Twilio account.

### Step 1: Clone the Repository

```bash
git clone https://github.com/mruzairkhanba-ai/Uzair-Khan-The-CEO-of-Mevro-Ai-Project.git
```

### Step 2: Open the Project

```bash
cd Uzair-Khan-The-CEO-of-Mevro-Ai-Project
```

### Step 3: Install Dependencies

```bash
bun install
```

### Step 4: Configure Environment Variables

Create a `.env` file using the provided `.env.example` template.

```bash
cp .env.example .env
```

For Windows PowerShell:

```powershell
Copy-Item .env.example .env
```

Add the required API keys and configuration values.

### Step 5: Configure Firebase

1. Create a Firebase project.
2. Enable Google Authentication.
3. Configure Cloud Firestore.
4. Add the Firebase web application configuration.
5. Review and deploy the provided Firestore security rules.

### Step 6: Start the Application

```bash
bun run dev
```

### Step 7: Build the Application

```bash
bun run build
```

## 11. Environment Variables

The project uses the following environment variables:

| Variable | Purpose |
|---|---|
| `GEMINI_API_KEY` | Gemini API authentication. |
| `APP_URL` | Application URL and trusted-origin configuration. |
| `ADMIN_EMAIL` | Administrator notification destination. |
| `EMAIL_PROVIDER` | Email provider selection. |
| `EMAIL_API_KEY` | Email provider API key. |
| `EMAIL_FROM` | Verified sender address. |
| `TWILIO_ACCOUNT_SID` | Twilio account identifier. |
| `TWILIO_AUTH_TOKEN` | Twilio authentication token. |
| `TWILIO_FROM_NUMBER` | Configured Twilio phone number. |

**Security Warning:** Never expose private API keys in frontend code, public repositories, or browser logs. Keep credentials in server-side environment variables.

## 12. Project Structure

```text
Mevro-AI/
│
├── public/
│   └── assets/
│       ├── agents/
│       ├── aistudio/
│       └── mevro-hero-video.mp4
│
├── server/
│   ├── emailNotifier.ts
│   ├── meetingAgents.ts
│   ├── meetingIntegrations.ts
│   ├── meetingRoutes.ts
│   └── mevroAgentConfig.ts
│
├── src/
│   ├── assets/
│   │   └── images/
│   │
│   ├── components/
│   │   ├── AdminPipelineModal.tsx
│   │   ├── AutomationCalculator.tsx
│   │   ├── BenefitsSection.tsx
│   │   ├── ErrorBoundary.tsx
│   │   ├── FeedbackCarouselSection.tsx
│   │   ├── HeroDemoSection.tsx
│   │   ├── ProcessAndFaqs.tsx
│   │   ├── ProjectBriefPanel.tsx
│   │   ├── ServicesSection.tsx
│   │   └── VoiceSalesConsole.tsx
│   │
│   ├── data/
│   │   └── mevroCatalog.ts
│   │
│   ├── lib/
│   │   └── firebase.ts
│   │
│   ├── meeting/
│   │   ├── agentRegistry.ts
│   │   ├── audioPlayback.ts
│   │   ├── csvAnalytics.ts
│   │   ├── exportUtils.ts
│   │   ├── llmProvider.ts
│   │   ├── mediaControllers.ts
│   │   ├── profileStorage.ts
│   │   ├── speechService.ts
│   │   ├── types.ts
│   │   └── voiceRouter.ts
│   │
│   ├── App.tsx
│   ├── index.css
│   └── main.tsx
│
├── .env.example
├── firestore.rules
├── firebase-applet-config.json
├── index.html
├── package.json
├── server.ts
├── security_spec.md
├── walkthrough.md
├── tsconfig.json
└── vite.config.ts
```

## 13. Security

The project includes several security measures:

- Server-side API key management.
- Firebase Authentication.
- Firestore security rules.
- Lead validation and contact consent.
- Input validation and sanitisation.
- Trusted-origin validation.
- API and WebSocket rate limiting.
- Request payload and session limits.
- Browser security headers.
- Human approval for supported email and calling actions.

The `security_spec.md` file contains additional security requirements.

## 14. Implementation Notes

- Gemini-powered voice and meeting functionality depends on a valid API key and provider availability.
- Email sending requires valid email-provider credentials.
- Outbound calling requires Twilio configuration and approval.
- WhatsApp, calendar, CRM, and other external business integrations require their own implementation and credentials.
- The Video Editor agent can prepare scripts, storyboards, and editing guidance; automated cloud MP4 rendering is not connected.
- AI-generated research and reports should be reviewed before business use.

## 15. Available Scripts

| Command | Description |
|---|---|
| `bun run dev` | Starts the development server. |
| `bun run build` | Builds the frontend application. |
| `bun run preview` | Previews the production frontend build. |
| `bun run lint` | Runs TypeScript checks. |
| `bun run start` | Runs the declared production start command. |
| `bun run clean` | Removes generated build files. |

## 16. Team

**Project Name:** Mevro AI – Full AI Agency

**Developed By:**

- **Uzair Khan**
- **Faruk**
- **Shah Arif**

**GitHub Repository:**

https://github.com/mruzairkhanba-ai/Uzair-Khan-The-CEO-of-Mevro-Ai-Project

---

*Mevro AI – Building intelligent business workflows through AI agents, automation, and Gemini-powered experiences.*
