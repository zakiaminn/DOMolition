# DOMolition

> *"Because sometimes the only valid response to centering a div is blowing up the entire UI."*

Blow up any piece of UI. DOMolition snapshots a DOM element, hides the real one, and destroys the picture on a full-screen canvas: shattered glass, a controlled demolition, a katana slice, a melt, a Thanos-style disintegrate, and more. It ships as a React component **and** as one plain-JS function that works anywhere.

**[▶ Try it live](https://zakiaminn.github.io/DOMolition/)**

<p align="center">
  <img src="https://raw.githubusercontent.com/zakiaminn/DOMolition/main/assets/glasseffectdemo.gif" alt="DOMolition shattering a hearings board on a web page into glass shards" width="640" />
</p>

**Good for:** delete buttons that *feel* like deleting · 404 and error pages · dismissing notifications · easter eggs · portfolio and landing-page moments.

## Installation

```bash
npm install domolition
```

React (v18+) is only needed for the `RageQuitWrapper` component. The plain-JS `shatter()` function has no framework dependency.

## Usage

### Plain JS (Vue, Svelte, Astro, vanilla, anything)

```js
import { shatter } from 'domolition/vanilla';

const card = document.querySelector('#card');
const boom = shatter(card, { effect: 'disintegrate', clearRubbleAfter: 800 });

await boom.gone;  // broken up, within about a second
card.remove();    // the pieces keep falling
```

This works with any effect: `clearRubbleAfter` fades away the rubble that some of them leave. To wait until everything has come to rest, use `boom.finished`. To bring the card back, call `boom.reset()`.

### No build step: a `<script>` tag

```html
<script src="https://unpkg.com/domolition@1/dist/domolition.global.js"></script>
<script>
  document.querySelector('#delete').onclick = () =>
    DOMolition.shatter(document.querySelector('#card'), { effect: 'slice', clearRubbleAfter: 800 });
</script>
```

### React

The `RageQuitWrapper` component is controlled imperatively via a ref, so you can trigger the effect from any button. It ships with `"use client"`, so it drops straight into the Next.js App Router.
```tsx
import React, { useRef } from 'react';
import { RageQuitWrapper, RageQuitRef } from 'domolition';

export const Application = () => {
  const shatterRef = useRef<RageQuitRef>(null);

  return (
    <main style={{ padding: '2rem' }}>
      <button onClick={() => shatterRef.current?.triggerShatter()}>
        Initiate Destruction
      </button>

      <RageQuitWrapper
        ref={shatterRef}
        effect="glass"
        shardCount={150}
        onShatterComplete={() => console.log('Simulation terminated.')}
      >
        <section style={{ padding: '2rem', border: '1px solid #ccc', background: '#fff' }}>
          <h1>System Dashboard</h1>
          <p>This interface remains fully functional until the sequence is triggered.</p>
        </section>
      </RageQuitWrapper>
    </main>
  );
};
```

The wrapper is an `inline-block` div, so it shrinks to fit its content. For content that should fill its parent, change that with `style`:

```tsx
<RageQuitWrapper ref={shatterRef} style={{ display: 'block' }}>
  <YourFullWidthComponent />
</RageQuitWrapper>
```

The default `display` and `transition` are inline styles, so a class can't override them. Use `style` for those two.

To delete an item from a list, take it out in `onGone`. The list closes the gap while the pieces are still falling:

```tsx
const Item = ({ item, onDelete }) => {
  const [isDeleted, setIsDeleted] = useState(false);
  return (
    <RageQuitWrapper isShattered={isDeleted} clearRubbleAfter={800} onGone={onDelete}>
      {item.name} <button onClick={() => setIsDeleted(true)}>Delete</button>
    </RageQuitWrapper>
  );
};

// In the list:
items.map((item) => (
  <Item key={item.id} item={item} onDelete={() => setItems((all) => all.filter(({ id }) => id !== item.id))} />
));
```

This needs `clearRubbleAfter`. With it, a wrapper that unmounts while its effect plays lets the effect finish and sweep up. Without it, unmounting removes the effect at once. No callbacks are called after unmounting.

While the UI is destroyed, changes to `opacity`, `pointerEvents` and `transition` in `style` wait until it is reset, so a re-render can't bring it back early. Other styles apply right away.

### Only the effects you use

The imports above bring all seven effects, about 57 kB gzipped with their dependencies. To make that less, import the effects themselves and pass them without quotes:

```js
import { shatter, melt } from 'domolition/effects';

shatter(card, { effect: melt });
```

```tsx
import { RageQuitWrapper, melt } from 'domolition/effects/react';

<RageQuitWrapper effect={melt}>
  <YourComponent/>
</RageQuitWrapper>
```

Your bundler then leaves out the rest. On its own, `melt` or `disintegrate` comes to about 17 kB, `grid`, `implode`, `collapse` or `slice` to about 45 kB, and `glass` to about 52 kB. `effect` is required here, and everything else works the same. With `require()` you still get all seven.

## Physics Engines (Effects)

DOMolition ships seven destruction engines, selected with `effect` (a prop on the wrapper, an option for `shatter()`). Try them all on the [demo page](https://zakiaminn.github.io/DOMolition/).

### 1. The Glass Engine (`effect="glass"`)
Simulates brittle fracture. The UI cracks first (Pre-Fracture Phase), holding tension for 250ms, before shattering into jagged, realistic glass shards using Voronoi tessellation and a deterministic jitter-grid for performance.
![glass engine demo](https://raw.githubusercontent.com/zakiaminn/DOMolition/main/assets/glasseffectdemo.gif)
**Usage:**
```tsx
{/* shardCount controls the number of jagged pieces */}
<RageQuitWrapper effect="glass" shardCount={200}>
  <YourComponent/>
</RageQuitWrapper>
```

### 2. The Implode Engine (`effect="implode"`)
A high-energy inward collapse. The UI is broken into a grid, and forces pull all pieces toward the center of mass, where they shrink and vanish.
![implode engine demo](https://raw.githubusercontent.com/zakiaminn/DOMolition/main/assets/implodeffectdemo.gif)
**Usage:**
```tsx
{/* rows and cols set the grid subdivisions that get pulled inward */}
<RageQuitWrapper effect="implode" rows={25} cols={20}>
  <YourComponent/>
</RageQuitWrapper>
```

### 3. The Grid Engine (`effect="grid"`)
The classic blocky explosion. The UI splits into a clean grid of rectangles that explode outward.
![grid engine demo](https://raw.githubusercontent.com/zakiaminn/DOMolition/main/assets/grideffectdemo.gif)
**Usage:**
```tsx
<RageQuitWrapper effect="grid" rows={12} cols={10}>
  <YourComponent/>
</RageQuitWrapper>
```

### 4. The Collapse Engine (`effect="collapse"`)
A controlled demolition. The UI shudders for a beat, then the charges go: it gives way from the bottom up, caving in toward the middle, and settles into a heap with a puff of dust where the rubble lands.
![collapse engine demo](https://raw.githubusercontent.com/zakiaminn/DOMolition/main/assets/collapseeffectdemo.gif)
**Usage:**
```tsx
{/* rows and cols set the size of the masonry blocks */}
<RageQuitWrapper effect="collapse" rows={14} cols={12}>
  <YourComponent/>
</RageQuitWrapper>
```

### 5. The Slice Engine (`effect="slice"`)
One katana stroke. A blade of light crosses the UI on a random diagonal, the two halves hang in the air for a beat and slide apart along the cut, then drop.
![slice engine demo](https://raw.githubusercontent.com/zakiaminn/DOMolition/main/assets/sliceeffectdemo.gif)
**Usage:**
```tsx
<RageQuitWrapper effect="slice">
  <YourComponent/>
</RageQuitWrapper>
```

### 6. The Melt Engine (`effect="melt"`)
Structural integrity: gone. The UI sags into wide drips that stretch and fade as they slide down the screen. Pure canvas, no physics bodies.
![melt engine demo](https://raw.githubusercontent.com/zakiaminn/DOMolition/main/assets/melteffectdemo.gif)
**Usage:**
```tsx
<RageQuitWrapper effect="melt">
  <YourComponent/>
</RageQuitWrapper>
```

### 7. The Disintegrate Engine (`effect="disintegrate"`)
*"I don't feel so good."* The UI crumbles into dust in a ragged sweep from left to right, each grain carried up and away on a turbulent breeze. The particle count is capped, so it stays smooth on big elements too.
![disintegrate engine demo](https://raw.githubusercontent.com/zakiaminn/DOMolition/main/assets/disintegrateeffectdemo.gif)
**Usage:**
```tsx
<RageQuitWrapper effect="disintegrate">
  <YourComponent/>
</RageQuitWrapper>
```

Building an effect picker? Every effect name is exported:
```tsx
import { EFFECTS, type DestructionEffect } from 'domolition';
// EFFECTS → ['grid', 'glass', 'implode', 'collapse', 'slice', 'melt', 'disintegrate']
```

## API Reference

### `RageQuitWrapperProps`

| Property | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `children` | `React.ReactNode` | required | The DOM sub-tree to be captured and simulated. |
| `effect` | `'grid' \| 'glass' \| 'implode' \| 'collapse' \| 'slice' \| 'melt' \| 'disintegrate'` | `'glass'` | The destruction engine to use. Read when the effect fires, so changing it mid-animation is safe. |
| `isShattered` | `boolean` | `false` | A declarative fallback prop to trigger the shatter effect. |
| `shardCount` | `number` | `150` | The approximate number of shards generated by the `glass` engine. |
| `rows` | `number` | `10` | The number of vertical subdivisions (down the height) for the `grid`, `implode` and `collapse` engines. |
| `cols` | `number` | `8` | The number of horizontal subdivisions (across the width) for the `grid`, `implode` and `collapse` engines. |
| `onGone` | `() => void` | `undefined` | Called once when the UI is visually gone, within about a second of the effect starting. The moment to remove it: see [React](#react). |
| `onShatterComplete` | `() => void` | `undefined` | Called once when the effect finishes: the rubble has settled (it stays on screen until `reset()` or `clearRubbleAfter`), or the element has fully melted, dissolved or imploded. An inline arrow is fine; it won't re-trigger the effect. |
| `reducedMotion` | `'respect' \| 'ignore'` | `'respect'` | How to treat `prefers-reduced-motion`. See [Accessibility](#accessibility). |
| `clearRubbleAfter` | `number` (ms) | `undefined` | Fade leftover rubble away this long after the effect finishes. By default it stays until `reset()`. Also lets the effect finish when the wrapper unmounts. |
| `zIndex` | `number` | `9999` | z-index of the full-screen effect canvas. |
| `onError` | `(error: unknown) => void` | `undefined` | Called when the capture fails. The UI is already back on screen, so the effect can be triggered again. Without it, the error is logged to the console. |
| `className` | `string` | `undefined` | Class for the wrapper element. |
| `style` | `React.CSSProperties` | `undefined` | Styles for the wrapper element, merged over its default `display: inline-block`. See [React](#react). |

### `RageQuitRef` (Imperative API)

| Method | Signature | Description |
| :--- | :--- | :--- |
| `triggerShatter` | `() => void` | Imperatively triggers the capture and subsequent physics simulation. |
| `reset` | `() => void` | Restores the original UI and tears down the simulation, so the effect can be triggered again. |

### `shatter(element, options?)` (plain JS)

Exported from `domolition/vanilla` (no React), from the main `domolition` entry, and as `window.DOMolition.shatter` in the `<script>` build.

`element` is any HTML element or a whole `<svg>`. For a shape inside an `<svg>`, the promises reject and nothing happens to it.

With `document.body`, everything you see in the window breaks, and the background of the page stays. `document.documentElement` (`<html>`) does the same.

| Option | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `effect` | `DestructionEffect` | `'glass'` | Which engine to run. |
| `shardCount` | `number` | `150` | Shards for `glass`. |
| `rows` / `cols` | `number` | `10` / `8` | Grid size for `grid`, `implode` and `collapse`. |
| `onComplete` | `() => void` | — | Called once when the effect finishes. |
| `clearRubbleAfter` | `number` (ms) | — | Fade leftover rubble away this long after the effect finishes, also when the element has been removed. By default it stays until `reset()`. `implode`, `melt` and `disintegrate` leave none, so their canvas is removed as soon as they finish. |
| `zIndex` | `number` | `2147483000` | z-index of the full-screen effect canvas. |
| `reducedMotion` | `'respect' \| 'ignore'` | `'respect'` | How to treat `prefers-reduced-motion`. See [Accessibility](#accessibility). |

Returns a `ShatterHandle`:

| Member | Type | Description |
| :--- | :--- | :--- |
| `gone` | `Promise<void>` | Resolves when the element is visually gone, within about a second of the effect starting and never after `finished`. You can remove the element from then on: the effect plays on without it. Also resolves when `reset()` is called first, and rejects if the capture fails. |
| `finished` | `Promise<void>` | Resolves when the effect finishes (or `reset()` is called first). Rejects if the capture fails. |
| `reset` | `() => void` | Puts the element back exactly as it was and removes the canvas. Safe to call any time, more than once. |

The element keeps its place in the layout while hidden, so nothing jumps. Call `element.remove()` yourself if it's gone for good.

Calling `shatter()` again on the same element before `reset()` (a double click, say) returns the handle that is already running instead of starting a second effect. The new `onComplete` is still called, but the other options are ignored: `reset()` first to play a different effect.

Browsers show an open modal `<dialog>`, popover or fullscreen element above any z-index. If the element is inside one, or has one open inside it, the effect plays in front of it and `zIndex` isn't used.

What is open inside the element breaks with it, even when it's somewhere else on the screen. What you open after calling `shatter()` stays, and so does everything in browsers that don't have popovers yet.

Nothing is closed for you. If you destroy a dialog, or an element with a dialog open inside it, call the dialog's `close()` when the effect is over. Until then the page behind it stays dimmed and can't be used.

Images the browser won't let the page read (from another site without CORS headers) or that fail to load are left blank in the effect. Everything else plays as normal.

A `<video>` or `<canvas>` that shows something from another site without CORS headers is left blank too, except for a video whose poster is on screen and can be read.

An `<img>` that is still loading, such as a lazy one further down the page, is left blank too, so the effect doesn't wait for it. Backgrounds, masks, images in an SVG, video posters and fonts don't tell whether they have loaded: the effect waits for those for 3 seconds at most.

SVG icons can come from a sheet elsewhere on the page (`<use href="#star">`). Icons from a separate file (`<use href="/icons.svg#star">`) are missing in the effect.

## How it works

1.  **Capture**: `html-to-image` (`toCanvas`) takes a high-fidelity snapshot of the target node, resolving computed styles and modern CSS.
2.  **Simulate**: the bitmap is cut up to suit the engine: a Cartesian grid, a Voronoi tessellation (`d3-delaunay`), a single polygon split, vertical strips, or a cloud of dust grains. The physical engines turn each piece into a `matter-js` rigid body with mass, restitution and friction; `melt` and `disintegrate` are pure canvas.
3.  **Render**: the original element is hidden (layout kept) and a full-viewport canvas is placed over the page. A fixed-timestep `requestAnimationFrame` loop paints each piece, then stops itself once everything settles, leaving any rubble on screen.

## Core Dependencies

- **matter-js**: Resolves 2D rigid body collisions and kinematics.
- **d3-delaunay**: Powers the Voronoi tessellation math for realistic glass fractures.
- **html-to-image**: Executes the target DOM rasterization (replacing older html2canvas setups).

## Accessibility

DOMolition respects the user's `prefers-reduced-motion` setting (on macOS: System Settings →
Accessibility → Display → Reduce motion). When reduced motion is requested, triggering a shatter
skips the animation and fades the target out over 200ms instead (opacity only, no movement), then
reports it as usual: `onGone` and `onShatterComplete`, or `gone`, `onComplete` and `finished`. The
effect canvas is `aria-hidden`.

While the UI is destroyed it is `inert`, so nothing inside it can be focused or read out by a screen
reader until `reset()`. An `<svg>` can't be `inert`, so it gets `visibility: hidden` instead. If the
destroyed UI had the focus, the focus is lost: after a delete, move it somewhere sensible, such as
the next item in the list.

If the user explicitly asks to see the animation anyway, for example through a "play anyway"
control like the one on the [demo page](https://zakiaminn.github.io/DOMolition/), pass
`reducedMotion="ignore"` (React) or `{ reducedMotion: 'ignore' }` (`shatter()`). Don't use it as a
blanket default. To build that control, `prefersReducedMotion()` is exported:

```js
import { prefersReducedMotion } from 'domolition/vanilla';
if (prefersReducedMotion()) showPlayAnywayButton();
```

## License

MIT © Zaki Amin Ahmad