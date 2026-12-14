<div align="center">

# ⚡ NEXUS AI — Next-Gen Prompt & Workflow Studio

**A cyberpunk-inspired, full-stack AI Prompt Engineering, Multi-Step Node Workflow, and Multi-Model Arena Studio.**

[![Live Demo](https://shields.io)](https://nexus-ai-pro-ten.vercel.app)
[![React](https://shields.io)](https://reactjs.org)
[![Tailwind CSS](https://shields.io)](https://tailwindcss.com)
[![Supabase](https://shields.io)](https://supabase.com)
[![Vercel](https://shields.io)](https://vercel.com)

[Launch Live App](https://nexus-ai-pro-ten.vercel.app) • [Report Bug](https://github.com) • [Request Feature](https://github.com)

</div>

---

## 🚀 Overview

**NEXUS AI** is built for AI engineers, creators, and power users who want to move beyond single-box chatting. It combines visual node-based prompt chaining, real-time side-by-side LLM benchmarking, and one-click prompt optimization inside a high-contrast cyberpunk workspace.

---

## ✨ Core Capabilities

* **🪄 1-Click Magic Boost (`/api/boost`):** Automatically restructures raw, basic ideas into high-precision, production-grade system prompts using structured prompt engineering frameworks.
* **⚔️ Multi-Model Arena Battle:** Run the exact same prompt across multiple LLMs (**Gemini** & **Groq**) simultaneously and compare latency, structure, and output quality side-by-side.
* **🔗 Visual Node Workflow Builder:** Chain up to 8 sequential prompt nodes together where the output of one node dynamically feeds into the next.
* **⚡ Interactive Playground & Live Preview:** Inject dynamic variables (`{{variable}}`), test edge cases, and preview formatted outputs in real time.
* **🔐 Enterprise-Grade Auth & RLS:** Seamless Google OAuth and Email authentication backed by **Supabase PostgreSQL** with strict Row-Level Security (RLS) policies.
* **💳 Automated SaaS Billing:** Integrated webhook architecture (`/api/webhook`) supporting instant PRO tier upgrades and daily credit allocation.

---

## 🛠️ System Architecture & Tech Stack

| Layer | Technology | Purpose |
| :--- | :--- | :--- |
| **Frontend** | React, Vite, Tailwind CSS | Responsive cyberpunk UI, node graph canvas, and state management |
| **Backend / Edge** | Vercel Serverless Functions | Secure API proxying (`/api/generate`, `/api/boost`, `/api/webhook`) |
| **AI Inference** | Google Gemini API & Groq API | Ultra-fast inference and multi-model arena comparison |
| **Database & Auth** | Supabase (PostgreSQL + Auth) | User profiles, credit tracking, and Row-Level Security |
| **Deployment** | Vercel Edge Network | Continuous deployment with SPA routing via `vercel.json` |

---

## 📂 Project Structure

```text
nexus-ai-pro/
├── api/                  # Vercel Serverless Functions
│   ├── boost.js          # AI Prompt Optimizer endpoint
│   ├── generate.js       # Core LLM inference handler
│   ├── health.js         # API status & diagnostics
│   └── webhook.js        # Payment & PRO tier provisioning webhook
├── public/               # SEO assets (sitemap.xml, robots.txt)
├── src/
│   ├── components/       # Modular UI (ArenaBattle, NodeWorkflow, LivePreview, etc.)
│   ├── lib/              # Supabase client & dynamic variable parsers
│   ├── App.jsx           # Main application shell & state controller
│   └── index.css         # Custom cyberpunk styling & animations
└── vercel.json           # SPA rewrite & routing rules
```

---

## ⚙️ Local Development Setup

1. **Clone the repository**
   ```bash
   git clone https://github.com
   cd nexus-ai-pro
   ```

2. **Install dependencies**
   ```bash
   npm install
   ```

3. **Configure Environment Variables**
   Create a `.env` file in the root directory and add your keys:
   ```env
   VITE_SUPABASE_URL=your_supabase_project_url
   VITE_SUPABASE_ANON_KEY=your_supabase_anon_key
   GEMINI_API_KEY=your_gemini_api_key
   GROQ_API_KEY=your_groq_api_key
   ```

4. **Start the development server**
   ```bash
   npm run dev
   ```

---

<div align="center">

Built by **[Aethelarchon](https://github.com)** • Engineered for the next generation of AI workflows.

</div>
