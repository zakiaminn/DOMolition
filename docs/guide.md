# Guide

Everything about DOMolition that isn't in the [README](../README.md). To see the effects, open the [demo page](https://zakiaminn.github.io/DOMolition/).

- [Plain JavaScript](#plain-javascript)
- [A `<script>` tag](#a-script-tag)
- [React](#react): [size](#size), [deleting from a list](#deleting-from-a-list), [styles](#styles)
- [The seven effects](#the-seven-effects)
- [Only the effects you use](#only-the-effects-you-use)
- [All options](#all-options): [`shatter()`](#shatterelement-options), [`RageQuitWrapper`](#ragequitwrapper)
- [Special cases](#special-cases)
- [Accessibility](#accessibility)
- [How it works](#how-it-works)

## Plain JavaScript

This works in Vue, Svelte, Astro or without a framework. The `shatter()` function doesn't need React.

```js
import { shatter } from 'domolition/vanilla';

const card = document.querySelector('#card');
const boom = shatter(card, { effect: 'disintegrate', clearRubbleAfter: 800 });

await boom.gone;  // broken up, within about a second
card.remove();    // the pieces keep falling
```

This works with any effect: `clearRubbleAfter` fades away the rubble that some of them leave. To wait until everything has come to rest, use `boom.finished`. To bring the card back, call `boom.reset()`.

## A `<script>` tag

For pages without a build step:

```html
<script src="https://unpkg.com/domolition@1/dist/domolition.global.js"></script>
<script>
  document.querySelector('#delete').onclick = () =>
    DOMolition.shatter(document.querySelector('#card'), { effect: 'slice', clearRubbleAfter: 800 });
</script>
```

## React

`RageQuitWrapper` needs React 18 or newer. You start the effect through a ref, so any button can do it. It ships with `"use client"`, so it works in the Next.js App Router as it is.

```tsx
import { useRef } from 'react';
import { RageQuitWrapper, type RageQuitRef } from 'domolition';

export const Card = () => {
  const card = useRef<RageQuitRef>(null);
  return (
    <>
      <RageQuitWrapper ref={card} effect="glass" onShatterComplete={() => console.log('All settled')}>
        <p>Your card</p>
      </RageQuitWrapper>
      <button onClick={() => card.current?.triggerShatter()}>Break it</button>
      <button onClick={() => card.current?.reset()}>Put it back</button>
    </>
  );
};
```

### Size

The wrapper is an `inline-block` div, so it shrinks to fit its content. For content that should fill its parent, change that with `style`:

```tsx
<RageQuitWrapper ref={card} style={{ display: 'block' }}>
  <YourFullWidthComponent />
</RageQuitWrapper>
```

### Deleting from a list

Take the item out in `onGone`. The list closes the gap while the pieces are still falling:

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

### Styles

The default `display` and `transition` are inline styles, so a class can't override them. Use `style` for those two.

While the UI is destroyed, changes to `opacity`, `pointerEvents` and `transition` in `style` wait until it is reset, so a re-render can't bring it back early. Other styles apply right away.

## The seven effects

Choose one with `effect`: a prop on the wrapper, an option for `shatter()`.

### `glass`

Cracks first and holds for 250 ms, then shatters into jagged shards. Without enough room below and beside the UI, the heap of shards sinks out of view, such as when the UI covers more than half of the window or is a wide bar at the bottom. `shardCount` sets about how many, such as `shardCount={200}`.

![The board cracks like glass and falls into a heap of shards](../assets/glasseffectdemo.gif)

### `implode`

Breaks into a grid and is pulled into the middle, where the pieces shrink and vanish. `rows` and `cols` set the grid, such as `rows={25} cols={20}`.

![The board breaks into small blocks that are sucked into its middle until nothing is left](../assets/implodeffectdemo.gif)

### `grid`

The classic blocky explosion: a clean grid of rectangles that fly outward. Without enough room below and beside the UI, the heap of pieces sinks out of view, such as when the UI covers more than half of the window or is a wide bar at the bottom. `rows` and `cols` set the grid, such as `rows={12} cols={10}`.

![The board blows apart in blocks that fly in all directions and pile up](../assets/grideffectdemo.gif)

### `collapse`

A controlled demolition. The UI shudders for a beat, then gives way from the bottom up, caves in toward the middle and settles into a heap, with a puff of dust where the rubble lands. Without enough room below the UI, the heap sinks out of view. `rows` and `cols` set the size of the blocks, such as `rows={14} cols={12}`.

![The board caves in from the bottom up, like a building being demolished](../assets/collapseeffectdemo.gif)

### `slice`

One katana stroke. A blade of light crosses the UI on a random diagonal. The two halves hang in the air for a beat, slide apart along the cut, then drop.

![A white line cuts the board in two, and the halves slide apart and drop](../assets/sliceeffectdemo.gif)

### `melt`

Structural integrity: gone. The UI sags into wide drips that stretch and fade as they slide down the screen.

![The board sags into long drips that run down the page](../assets/melteffectdemo.gif)

### `disintegrate`

*"I don't feel so good."* The UI crumbles into dust from left to right, and each grain is carried up and away on a breeze. The number of grains is capped, so it stays smooth on big elements too.

![The board turns to dust from left to right and blows away](../assets/disintegrateeffectdemo.gif)

### Building an effect picker?

Every effect name is exported:

```tsx
import { EFFECTS, type DestructionEffect } from 'domolition';
// EFFECTS → ['grid', 'glass', 'implode', 'collapse', 'slice', 'melt', 'disintegrate']
```

## Only the effects you use

> Needs version 1.6.0 or newer.

The imports above bring all seven effects, about 59 kB gzipped with their dependencies. To make that less, import the effects themselves and pass them without quotes:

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

Your bundler then leaves out the rest. On its own, `melt` or `disintegrate` comes to about 19 kB, `grid`, `implode`, `collapse` or `slice` to about 47 kB, and `glass` to about 55 kB. `effect` is required here, and everything else works the same. With `require()` you still get all seven.

## All options

### `shatter(element, options?)`

Exported from `domolition/vanilla` (no React), from the main `domolition` entry, and as `window.DOMolition.shatter` in the `<script>` build.

| Option | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `effect` | `DestructionEffect` | `'glass'` | Which effect to play. |
| `shardCount` | `number` | `150` | Shards for `glass`. |
| `rows` / `cols` | `number` | `10` / `8` | Grid size for `grid`, `implode` and `collapse`. |
| `onComplete` | `() => void` | — | Called once when the effect finishes. |
| `clearRubbleAfter` | `number` (ms) | — | Fade leftover rubble away this long after the effect finishes, also when the element has been removed. By default it stays until `reset()`. `implode`, `melt` and `disintegrate` leave none, so their canvas is removed as soon as they finish. |
| `zIndex` | `number` | `2147483000` | z-index of the full-screen effect canvas. |
| `reducedMotion` | `'respect' \| 'ignore'` | `'respect'` | How to treat `prefers-reduced-motion`. See [Accessibility](#accessibility). |

It returns a `ShatterHandle`:

| Member | Type | Description |
| :--- | :--- | :--- |
| `gone` | `Promise<void>` | Resolves when the element is visually gone, within about a second of the effect starting and never after `finished`. You can remove the element from then on: the effect plays on without it. Also resolves when `reset()` is called first, and rejects if the capture fails. |
| `finished` | `Promise<void>` | Resolves when the effect finishes (or `reset()` is called first). Rejects if the capture fails. |
| `reset` | `() => void` | Puts the element back exactly as it was and removes the canvas. Safe to call any time, more than once. |

The element keeps its place in the layout while hidden, so nothing jumps. Call `element.remove()` yourself if it's gone for good.

### `RageQuitWrapper`

| Property | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `children` | `React.ReactNode` | required | What to destroy. |
| `effect` | `'grid' \| 'glass' \| 'implode' \| 'collapse' \| 'slice' \| 'melt' \| 'disintegrate'` | `'glass'` | Which effect to play. Read when the effect fires, so changing it mid-animation is safe. |
| `isShattered` | `boolean` | `false` | `true` starts the effect and `false` puts the UI back. Use it instead of the ref. |
| `shardCount` | `number` | `150` | About how many shards `glass` makes. |
| `rows` | `number` | `10` | How many pieces down the height, for `grid`, `implode` and `collapse`. |
| `cols` | `number` | `8` | How many pieces across the width, for `grid`, `implode` and `collapse`. |
| `onGone` | `() => void` | `undefined` | Called once when the UI is visually gone, within about a second of the effect starting. The moment to remove it: see [Deleting from a list](#deleting-from-a-list). |
| `onShatterComplete` | `() => void` | `undefined` | Called once when the effect finishes: the rubble has settled (it stays on screen until `reset()` or `clearRubbleAfter`), or the element has fully melted, dissolved or imploded. An inline arrow is fine; it won't re-trigger the effect. |
| `reducedMotion` | `'respect' \| 'ignore'` | `'respect'` | How to treat `prefers-reduced-motion`. See [Accessibility](#accessibility). |
| `clearRubbleAfter` | `number` (ms) | `undefined` | Fade leftover rubble away this long after the effect finishes. By default it stays until `reset()`. Also lets the effect finish when the wrapper unmounts. |
| `zIndex` | `number` | `9999` | z-index of the full-screen effect canvas. |
| `onError` | `(error: unknown) => void` | `undefined` | Called when the capture fails. The UI is already back on screen, so the effect can be triggered again. Without it, the error is logged to the console. |
| `className` | `string` | `undefined` | Class for the wrapper element. |
| `style` | `React.CSSProperties` | `undefined` | Styles for the wrapper element, merged over its default `display: inline-block`. See [Styles](#styles). |

Its ref, a `RageQuitRef`, has two functions:

| Method | Signature | Description |
| :--- | :--- | :--- |
| `triggerShatter` | `() => void` | Starts the effect. |
| `reset` | `() => void` | Puts the UI back and removes the effect, so it can be triggered again. |

## Special cases

### Calling it twice

Calling `shatter()` again on the same element before `reset()` (a double click, say) returns the handle that is already running instead of starting a second effect. The new `onComplete` is still called, but the other options are ignored: `reset()` first to play a different effect.

### Dialogs, popovers and fullscreen

Browsers show an open modal `<dialog>`, popover or fullscreen element above any z-index. If the element is inside one, or has one open inside it, the effect plays in front of it and `zIndex` isn't used.

What is open inside the element breaks with it, even when it's somewhere else on the screen. This needs version 1.6.0 or newer. What you open after calling `shatter()` stays, and so does everything in browsers that don't have popovers yet.

Nothing is closed for you. If you destroy a dialog, or an element with a dialog open inside it, call the dialog's `close()` when the effect is over. Until then the page behind it stays dimmed and can't be used.

### The whole page

> Needs version 1.6.0 or newer.

With `document.body`, everything you see in the window breaks, and the background of the page stays. `document.documentElement` (`<html>`) does the same.

### Images

Images the browser won't let the page read (from another site without CORS headers) or that fail to load are left blank in the effect. Everything else plays as normal.

### Videos, canvases and images that are still loading

> Needs version 1.6.0 or newer.

A `<video>` or `<canvas>` that shows something from another site without CORS headers is left blank too, except for a video whose poster is on screen and can be read.

An `<img>` that is still loading, such as a lazy one further down the page, is left blank too, so the effect doesn't wait for it. Backgrounds, masks, images in an SVG, video posters and fonts don't tell whether they have loaded: the effect waits for those for 3 seconds at most.

### SVG

> Needs version 1.6.0 or newer.

`element` is any HTML element or a whole `<svg>`. For a shape inside an `<svg>`, the promises reject and nothing happens to it.

SVG icons can come from a sheet elsewhere on the page (`<use href="#star">`). Icons from a separate file (`<use href="/icons.svg#star">`) are missing in the effect.

## Accessibility

DOMolition respects the user's `prefers-reduced-motion` setting (on macOS: System Settings → Accessibility → Display → Reduce motion). When reduced motion is requested, triggering a shatter skips the animation and fades the target out over 200ms instead (opacity only, no movement), then reports it as usual: `onGone` and `onShatterComplete`, or `gone`, `onComplete` and `finished`. The effect canvas is `aria-hidden`.

While the UI is destroyed it is `inert`, so nothing inside it can be focused or read out by a screen reader until `reset()`. An `<svg>` can't be `inert`, so it gets `visibility: hidden` instead. If the destroyed UI had the focus, the focus is lost: after a delete, move it somewhere sensible, such as the next item in the list.

If the user explicitly asks to see the animation anyway, for example through a "play anyway" control like the one on the [demo page](https://zakiaminn.github.io/DOMolition/), pass `reducedMotion="ignore"` (React) or `{ reducedMotion: 'ignore' }` (`shatter()`). Don't use it as a blanket default. To build that control, `prefersReducedMotion()` is exported:

```js
import { prefersReducedMotion } from 'domolition/vanilla';
if (prefersReducedMotion()) showPlayAnywayButton();
```

## How it works

1. **Capture:** [html-to-image](https://github.com/bubkoo/html-to-image) takes a picture of the element, with its computed styles.
2. **Simulate:** the picture is cut up to suit the effect: a grid, a Voronoi tessellation ([d3-delaunay](https://github.com/d3/d3-delaunay)), a single cut, vertical strips, or a cloud of dust grains. For most effects, each piece becomes a rigid body in [matter-js](https://github.com/liabru/matter-js), with mass, bounce and friction. `melt` and `disintegrate` are pure canvas.
3. **Render:** the original element is hidden (its place in the layout is kept) and a canvas the size of the window is placed over the page. A `requestAnimationFrame` loop with a fixed timestep draws each piece, then stops itself once everything settles, leaving any rubble on screen.
