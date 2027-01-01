# Contributing to packetstorm

Thank you for considering contributing to **packetstorm**!

## Development Setup

1. Fork and clone the repository:
   ```bash
   git clone https://github.com/thesamuraisteve/packetstorm.git
   cd packetstorm
   npm install
   ```
2. Run the local development server with live `esbuild` watching:
   ```bash
   npm run dev
   ```
3. Make your changes in `src/`, `index.html`, or `assets/style.css`.

## Quality Bar

Before submitting a Pull Request, please make sure all checks pass:

```bash
npm run typecheck
npm test
npm run build
```

- Keep `src/engine.ts`, `src/economy.ts`, `src/waves.ts`, and `src/storage.ts` DOM-free so they stay cleanly testable in Node via Vitest.
- Avoid introducing runtime dependencies (`dependencies` in `package.json` should remain empty).
- Include Vitest unit tests for new gameplay mechanics, economy formulas, or storage migrations.
- Commit the rebuilt `assets/app.js` if your PR changes TypeScript sources so GitHub Pages stays up to date.

## Pull Request Guidelines

- Keep PRs focused on a single feature, balance tweak, or bug fix.
- Clearly describe the gameplay or architectural motivation in the PR template.
