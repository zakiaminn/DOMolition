import { expect, expectSameLook, shatter, test, type Color } from './helpers';

// Straight edges on whole pixels, so the picture can be compared to the pixel.
const card = (css: string, shapes: string) => `
  <style>#target { --brand: orange; width: 200px; height: 120px; background: teal; color: rgb(200, 0, 0) } ${css}</style>
  <div id="target"><svg width="200" height="120" style="display: block">${shapes}</svg></div>`;

/** A 30x30 square, in one of the ten places on the card. */
const square = (place: number, attributes: string) =>
  `<rect x="${(place % 5) * 40 + 5}" y="${place < 5 ? 10 : 70}" width="30" height="30" ${attributes}/>`;

const styled: Record<string, string> = {
  'coloured by a class, a parent, a variable and currentColor': card(
    `.class { fill: orange; stroke: blue } .parent { fill: yellow } .variable { fill: var(--brand) }
     .current { fill: currentColor } .own { color: lime; fill: currentColor }`,
    `${square(0, 'class="class"')}<g class="parent">${square(1, '')}</g>${square(2, 'class="variable"')}
     ${square(3, 'class="current"')}${square(4, 'class="own"')}
     ${square(5, 'style="fill: var(--brand)"')}${square(6, 'fill="var(--brand)"')}`
  ),
  'with lines': card(
    `path { stroke: orange; stroke-width: 20px } .dashes { stroke-dasharray: 20px 10px; stroke-dashoffset: 5px }
     .caps { stroke-linecap: square } .thin { stroke-width: 4px; stroke-opacity: 0.5 }`,
    `<path class="dashes" d="M20 20H180"/><path class="caps" d="M20 50H180"/>
     <path class="thin" d="M20 80H180"/><path class="dashes" stroke-dasharray="20" d="M20 100H180"/>`
  ),
  'see-through or hidden': card(
    `.half, .group { opacity: 0.5 } .fill { fill-opacity: 0.5 } .none { display: none } .hidden { visibility: hidden } .shown { display: inline }`,
    `${square(0, 'class="half"')}<g class="group">${square(1, 'class="half"')}</g>${square(2, 'class="fill"')}
     ${square(3, 'class="none"')}${square(4, 'class="hidden"')}${square(5, 'class="shown" display="none"')}`
  ),
  'where a style sheet overrules what the shape says itself': card(
    `.fill { fill: orange } .important { fill: orange !important } .default { fill: black; stroke: none; opacity: 1 }`,
    `${square(0, 'class="fill" fill="blue"')}${square(1, 'class="important" style="fill: blue"')}
     ${square(2, 'class="default" fill="blue" stroke="white" stroke-width="6" opacity="0.5"')}
     ${square(3, 'class="fill" fill="url(#none)"')}${square(4, 'class="fill" fill="currentColor"')}`
  ),
  'with gradients and patterns': card(
    '.first { stop-color: orange } .last { stop-color: blue; stop-opacity: 0.5 } .dot { fill: orange } .gradient { fill: url(#gradient) }',
    `<linearGradient id="gradient"><stop class="first" offset="0.5"/><stop class="last" offset="0.5"/></linearGradient>
     <pattern id="pattern" width="10" height="10" patternUnits="userSpaceOnUse"><rect class="dot" width="5" height="5"/></pattern>
     <rect class="gradient" x="20" y="20" width="60" height="40"/><rect fill="url(#pattern)" x="100" y="20" width="60" height="40"/>`
  ),
  'with a clip path, masks and a marker': card(
    `.clip { fill: orange; clip-path: url(#clip) } .mask { fill: blue; mask: url(#mask) } .white { fill: white }
     .line { stroke: orange; stroke-width: 10px; marker-end: url(#marker) } .end { fill: blue }`,
    `<clipPath id="clip"><rect width="40" height="25"/></clipPath><mask id="mask"><rect class="white" y="70" width="70" height="15"/></mask>
     <marker id="marker" markerWidth="4" markerHeight="4" refY="2" viewBox="0 0 4 4"><rect class="end" width="4" height="4"/></marker>
     ${square(0, 'class="clip"')}${square(5, 'class="mask"')}${square(6, 'fill="lime" style="mask: url(#mask)"')}<path class="line" d="M100 60H140"/>`
  ),
  'moved and sized': card(
    `rect { fill: orange } .scale { transform: scale(0.8); transform-origin: center; transform-box: fill-box } .translate { translate: 5px 10px }
     .size { x: 90px; y: 20px; width: 20px; height: 40px } .wide { width: 35px }`,
    `${square(0, 'class="scale"')}${square(1, 'class="translate"')}<rect class="size"/>${square(3, 'class="wide"')}
     ${square(5, 'style="transform: translateX(var(--move)); --move: 10px"')}<g transform="translate(120 0)">${square(5, '')}</g>`
  ),
  'with other effects': card(
    '.filter { fill: orange; filter: invert(1) } .blend { fill: orange; mix-blend-mode: multiply } .order { stroke: orange; stroke-width: 10px; paint-order: stroke }',
    `${square(0, 'class="filter"')}${square(1, 'class="blend"')}${square(3, 'class="order"')}`
  ),
  // A shape in a <symbol> takes colours and sizes from each place that uses it.
  'with symbols': card(
    '.orange { color: orange; fill: orange } .blue { fill: blue }',
    `<symbol id="current"><rect fill="currentColor" width="30" height="30"/></symbol><symbol id="plain"><rect width="30" height="30"/></symbol>
     <symbol id="class"><rect class="blue" width="30" height="30"/></symbol><symbol id="percent" viewBox="0 0 10 10"><rect class="blue" width="50%" height="50%"/></symbol>
     <use class="orange" href="#current"/><use href="#current" x="40"/><use class="orange" href="#plain" x="80"/><use href="#class" x="120"/>
     <use href="#percent" y="60" width="60" height="60"/><g class="blue"><rect id="shape" x="80" y="70" width="30" height="30"/></g><use class="orange" href="#shape" x="40"/>`
  ),
  // Browsers round these when asked for the style.
  'with large numbers': card(
    '.a { fill: orange }',
    `<svg viewBox="1234567 7654321 200 120"><rect class="a" x="1234574" y="7654328" width="60" height="40"/>
     <g transform="translate(1234677 7654328)"><rect class="a" width="50" height="50"/></g></svg>`
  ),
  'that is scaled': `<div style="transform: scale(2); transform-origin: 0 0">${card('.a { fill: orange; stroke: blue; stroke-width: 4px }', square(0, 'class="a"'))}</div>`,
  'that is zoomed': `<div style="zoom: 2">${card('.a { fill: orange; stroke: blue; stroke-width: 4px }', square(0, 'class="a"'))}</div>`,
  'that needs no style sheet': card(
    '',
    `<style>.inside { fill: orange }</style><linearGradient id="gradient"><stop stop-color="yellow"/></linearGradient>
     <clipPath id="clip"><rect width="200" height="25"/></clipPath><mask id="mask"><rect width="200" height="25" fill="white"/></mask>
     <symbol id="symbol"><rect fill="currentColor" width="30" height="30"/></symbol>
     <g fill="orange" stroke="blue" stroke-width="4">${square(0, '')}${square(1, 'fill="none" stroke-dasharray="4 4"')}</g>
     ${square(2, 'class="inside"')}${square(3, 'clip-path="url(#clip)"')}${square(4, 'mask="url(#mask)"')}
     ${square(5, 'fill="url(#gradient)"')}${square(6, 'style="fill: lime; opacity: 0.5"')}<use href="#symbol" color="blue" x="85" y="70"/>`
  ),
};

for (const [name, html] of Object.entries(styled)) {
  test(`looks the same as on screen: an SVG ${name}`, async ({ render, page }) => {
    await expectSameLook(page, await render(html));
  });
}

test('looks the same as on screen: an SVG in a scrolled element', async ({ render, page }) => {
  const target = await render(`
    <style>.a { fill: orange }</style>
    <div id="target" style="width: 200px; height: 100px; overflow: auto">
      <svg width="180" height="300" style="display: block; margin-top: 30px">${square(0, 'class="a"')}<rect class="a" y="100" width="50" height="10"/></svg>
    </div>`);
  await target.evaluate((element) => element.scrollTo({ top: 25, behavior: 'instant' }));
  await expectSameLook(page, target);
});

test('text in an SVG looks the same with styles as with attributes', async ({ render, page }) => {
  // Text is smoothed differently in a picture, so this compares two pictures.
  const BLUE: Color = [0, 0, 200];
  const text = (id: string, attributes: string) =>
    `<div id="${id}" style="width: 300px"><svg width="300" height="80" style="display: block"><text x="250" y="50" ${attributes}>HELLO</text></svg></div>`;
  await render(`
    <style>.text { fill: rgb(0, 0, 200); font: bold 40px monospace; text-anchor: end; letter-spacing: 4px }</style>
    ${text('attributes', 'fill="rgb(0, 0, 200)" font-family="monospace" font-size="40" font-weight="bold" text-anchor="end" letter-spacing="4"')}
    ${text('styles', 'class="text"')}`);
  const painted = [];
  for (const id of ['#attributes', '#styles']) {
    const element = page.locator(id);
    const { y } = (await element.boundingBox())!;
    const run = await shatter(element, { shardCount: 4 });
    const { box, filled } = (await run.painted(BLUE))!;
    painted.push({ ...box, y: box.y - y, filled });
    await run.reset();
  }
  for (const [side, value] of Object.entries(painted[0])) {
    // The cracks are random, and can cover the edge of a letter.
    expect(Math.abs(painted[1][side as keyof (typeof painted)[0]] - value), side).toBeLessThanOrEqual(side === 'filled' ? 0.1 : 3);
  }
});

for (const outcome of ['worked', 'failed', 'was reset'] as const) {
  test(`shapes in an SVG are not touched by a capture that ${outcome}`, async ({ render, page, otherSite }) => {
    const target = await render(`
      <style>
        @keyframes blink { to { opacity: 0 } }
        .moves { fill: orange; animation: blink 100s infinite; transition: all 100s }
      </style>
      <svg width="0" height="0"><symbol id="icon"><rect class="moves" width="30" height="30"/></symbol></svg>
      <div id="target" style="width: 200px; height: 120px">
        <svg width="200" height="60">${square(0, 'class="moves"')}<g style="opacity: 0.5">${square(1, 'class="moves" fill="blue"')}</g><use xlink:href="#icon"/></svg>
        <canvas width="50" height="50"></canvas>
        <img src="${otherSite}/image.svg" width="40" height="40">
      </div>`);
    if (outcome === 'failed') {
      // With an image from another site drawn on it, a canvas can't be read.
      await page.locator('canvas').evaluate((canvas) =>
        (canvas as HTMLCanvasElement).getContext('2d')!.drawImage(document.querySelector('img')!, 0, 0)
      );
    }
    const look = () =>
      page.evaluate(async () => {
        // Events of what just started come a frame later.
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
        const svgs = [...document.querySelectorAll('svg')];
        const kept = [...document.querySelectorAll('*')].filter((node) => Object.hasOwn(node, 'cloneNode')).length;
        return { html: svgs.map((svg) => svg.outerHTML), kept, animations: document.getAnimations().map(({ startTime }) => startTime) };
      });
    const before = await look();
    expect(before.animations.length).toBeGreaterThanOrEqual(2);
    await page.evaluate(() => {
      const seen: string[] = [];
      const observer = new MutationObserver((records) => seen.push(...records.map(({ type }) => type)));
      document.querySelectorAll('svg').forEach((svg) => observer.observe(svg, { attributes: true, childList: true, subtree: true }));
      for (const type of ['animationstart', 'animationcancel', 'transitionrun']) document.addEventListener(type, () => seen.push(type));
      Object.assign(window, { seen });
    });

    const run = await shatter(target);
    if (outcome === 'worked') await run.canvas();
    if (outcome === 'failed') await expect(run.finished()).rejects.toThrow();
    if (outcome !== 'failed') await run.reset();
    expect(await look()).toEqual(before);
    expect(await page.evaluate(() => (window as unknown as { seen: string[] }).seen)).toEqual([]);
  });
}
