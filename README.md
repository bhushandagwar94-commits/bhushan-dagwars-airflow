# Bhushan Dagwar's AirFlow

A real-time, browser-based computer vision studio built with **React 19**, **TypeScript**, **Vite 8**, **Tailwind CSS v4**, and **MediaPipe Tasks Vision**. Everything runs 100% locally in your browser — no backend server, cloud database, or paid API required.

## Features

- **Draw & Predict**
  - Draw in the air with your index finger (or pinch) — or draw with mouse/touch.
  - Predicts **Line, Triangle, Square, Rectangle, Circle**, and **Alphabets (A–Z)** with **Top 3 guesses** and **Auto-Snap** vector beautification.
  - Smooth quadratic Bezier strokes, tuned One Euro filter, 6-frame motion-blur grace buffer, color swatches, stroke width slider, Undo (`Open Palm` to lift / `Fist hold` to undo), Clear, and **Export PNG**.
- **Finger Counter (2 Hands, 0–10)**
  - Tracks **both hands simultaneously** with distinct color skeletons.
  - Multi-cue thumb voting + 3D joint-angle straightness checks + mirrored Left/Right labeling.
  - Individual `UP / DOWN` chips per finger and animated counter readout.
- **Emotion & Mood**
  - Real-time MediaPipe `FaceLandmarker` blendshape detection (`Happy`, `Surprised`, `Sad`, `Angry`, `Focused`, `Neutral`).
  - EMA-smoothed expression signal bars, mood descriptions, and actionable mood suggestions.

## Local Development

```bash
npm install
npm run dev
```

Open `http://localhost:5173/` in Chrome or Edge and allow camera permission.

## Build & Typecheck

```bash
npm run typecheck
npm run build
npm run preview
```

## Deploy

The project includes `vercel.json` with proper `application/wasm` headers for the locally bundled MediaPipe WASM files under `public/wasm/`.

- **Vercel**: Import your GitHub repository and deploy (build command: `npm run build`, output directory: `dist`).
- **Netlify / Cloudflare Pages**: Set build command `npm run build` and publish directory `dist`.

> **Note:** Camera access (`getUserMedia`) requires HTTPS in production or `localhost` in development.
