# Yugidex

Yu-Gi-Oh! companion web app built with **React 19**, **Vite** and **MUI**.

**Live:** https://yugidex.vercel.app

## Features

- Card search and deck builder with drag and drop
- Custom card maker (including pendulum scales) with PNG/PDF export
- Life-points screen with sound effects, soundtrack, calculator and 1- or 2-player modes
- Battlefield screen with every Yu-Gi-Oh! zone (in progress, see `IMPLEMENTATION_PLAN.md`)

## Tech stack

| Area | Tools |
| --- | --- |
| UI | React 19, MUI, Emotion, React Router |
| Interactions | dnd-kit (drag and drop) |
| Export | html-to-image, jsPDF |
| OCR | Tesseract.js |
| Build / deploy | Vite, ESLint, Vercel |

## Running locally

```bash
npm install
npm run dev
```

## Author

Ronaldo Segundo Jr · [GitHub](https://github.com/ronaldosegundojr)
