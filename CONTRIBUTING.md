# Contributing

Found a bug or have an idea? [Open an issue](https://github.com/zakiaminn/DOMolition/issues). For more than a tiny fix, please do that before you start on a pull request.

## Build it

You need Node 22 or newer.

```bash
npm ci
npm run build
```

The result is in `dist/`. `npm run dev` builds again after every change.

## The demo page

```bash
npm ci --prefix demo
npm run dev --prefix demo
```

It uses the code in `src/` directly, so changes show up right away. It needs the first `npm ci` too. Every push to `main` puts it on [zakiaminn.github.io/DOMolition](https://zakiaminn.github.io/DOMolition/).

## Tests

| Command | What it does |
| :--- | :--- |
| `npm run typecheck` | Checks the types in `src/` and `e2e/` |
| `npm test` | Builds, then runs the browser tests in the Chrome you already have |
| `npm run check:package` | Installs the built package in an empty folder and checks its imports, types and sizes. Build first |

For Firefox and WebKit, install them once and choose one with `--project`:

```bash
npx playwright install firefox webkit
npx playwright test --project=webkit
```

These tests use `dist/` as well, so build first. Every pull request runs all of it in Chromium, Firefox and WebKit.

## Where things are

| Folder | What's in it |
| :--- | :--- |
| `src/shatter.ts` | Takes the picture, hides the element and starts the effect |
| `src/engines/` | The seven effects, one file each |
| `src/RageQuitWrapper.tsx` | The React component |
| `e2e/` | The browser tests |
| `demo/` | The demo page |
| `docs/guide.md` | Every option and special case |

## Pull requests

- One issue per pull request, with `Closes #n` in the description.
- A new option or special case goes in [the guide](docs/guide.md). The README stays short.
