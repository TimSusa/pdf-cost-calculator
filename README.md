# Multi-Page PDF Parser (POC)

This is a proof-of-concept multi-page PDF parser built with Next.js and `ai-sdk`. It runs without LangChain or LangGraph and uses a single LLM.

You can drag and drop multi-page PDFs and get a detailed overview of parts with measurements.

## Requirements

- `.env.local` must include `OPENROUTER_API_KEY` for the app to work properly.

## Install and Run (Simple Steps)

1. Install Node.js (LTS recommended).
2. Install dependencies:

```bash
pnpm install
```

3. Create `.env.local` in the project root:

```bash
OPENROUTER_API_KEY=your_key_here
```

4. Start the dev server:

```bash
pnpm dev
```

5. Open `http://localhost:3000` and drag a PDF onto the page.
