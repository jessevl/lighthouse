# Lighthouse app

The React PWA of Lighthouse. React 19, TypeScript, Vite 8, TanStack Router (file routes in `src/routes`), Zustand, Tailwind CSS 4, and the Frameer design kit as the git submodule `src/frameer`.

- How it is built: [../docs/architecture.md](../docs/architecture.md#frontend). Where each component lives: [src/components/COMPONENTS.md](src/components/COMPONENTS.md). The visual rules: [../docs/design/README.md](../docs/design/README.md).
- Setup, commands and tests (Vitest, Playwright): [../CONTRIBUTING.md](../CONTRIBUTING.md).

```sh
npm install
npm run dev            # Vite on :3000, proxying the API on :3011 (API_URL moves it)
npx vitest run         # unit tests
npx playwright test e2e/reader.spec.ts   # one e2e spec, mocked API
npm run build          # tsc -b && vite build, to dist/
```

License: AGPL-3.0 ([LICENSE](LICENSE)).
