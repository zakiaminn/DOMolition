<h1 align="center">DOMolition</h1>

<p align="center">A JavaScript library that breaks any part of a web page.</p>

<p align="center">
  <a href="https://zakiaminn.github.io/DOMolition/"><b>Try it live</b></a> ·
  <a href="https://www.npmjs.com/package/domolition">npm</a> ·
  <a href="https://github.com/zakiaminn/DOMolition/blob/main/docs/guide.md">Guide</a>
</p>

<p align="center">
  <a href="https://zakiaminn.github.io/DOMolition/"><img src="https://raw.githubusercontent.com/zakiaminn/DOMolition/main/assets/glasseffectdemo.gif" alt="A black notice board on a yellow web page cracks like glass and falls into a heap of shards" width="820"></a>
</p>

> *"Because sometimes the only valid response to centering a div is blowing up the entire UI."*

Pick a button, a card or a whole section, and DOMolition shatters it, melts it or cuts it in half. The real element is only hidden, so you can always bring it back. Good for delete buttons that feel like deleting, 404 pages and easter eggs.

There are seven effects: `glass` above, the four below, `implode` and `grid`.

<table>
  <tr>
    <td width="50%"><img src="https://raw.githubusercontent.com/zakiaminn/DOMolition/main/assets/collapseeffectdemo.gif" alt="The board caves in from the bottom up, like a building being demolished"><br><code>collapse</code> falls down like a building</td>
    <td width="50%"><img src="https://raw.githubusercontent.com/zakiaminn/DOMolition/main/assets/sliceeffectdemo.gif" alt="A white line cuts the board in two, and the halves slide apart and drop"><br><code>slice</code> cuts it in two</td>
  </tr>
  <tr>
    <td width="50%"><img src="https://raw.githubusercontent.com/zakiaminn/DOMolition/main/assets/melteffectdemo.gif" alt="The board sags into long drips that run down the page"><br><code>melt</code> drips down the screen</td>
    <td width="50%"><img src="https://raw.githubusercontent.com/zakiaminn/DOMolition/main/assets/disintegrateeffectdemo.gif" alt="The board turns to dust from left to right and blows away"><br><code>disintegrate</code> turns it to dust</td>
  </tr>
</table>

## Use it

1. Install it:

   ```bash
   npm install domolition
   ```

2. Break something. `clearRubbleAfter` sweeps up the pieces at the end:

   ```js
   import { shatter } from 'domolition/vanilla';

   const card = document.querySelector('#card');
   const broken = shatter(card, { effect: 'slice', clearRubbleAfter: 800 });
   ```

3. Take it off the page for good:

   ```js
   await broken.gone; // or bring it back with broken.reset()
   card.remove();     // the pieces keep falling
   ```

In React 18 or newer, wrap it instead:

```tsx
import { useRef } from 'react';
import { RageQuitWrapper, type RageQuitRef } from 'domolition';

export const Card = () => {
  const card = useRef<RageQuitRef>(null);
  return (
    <RageQuitWrapper ref={card} effect="glass">
      <button onClick={() => card.current?.triggerShatter()}>Delete</button>
    </RageQuitWrapper>
  );
};
```

If someone's device asks for less motion, the element fades out instead.

The [guide](https://github.com/zakiaminn/DOMolition/blob/main/docs/guide.md) has every option, deleting items from a list, and a `<script>` tag for pages without a build step.

## Build it yourself

`npm ci && npm run build`. [CONTRIBUTING.md](https://github.com/zakiaminn/DOMolition/blob/main/CONTRIBUTING.md) has the tests and the demo page.

## License

[MIT](https://github.com/zakiaminn/DOMolition/blob/main/LICENSE) © Zaki Amin Ahmad. Thanks to [matter-js](https://github.com/liabru/matter-js), [d3-delaunay](https://github.com/d3/d3-delaunay) and [html-to-image](https://github.com/bubkoo/html-to-image).
