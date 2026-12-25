import { expect, expectSameLook, shatter, test } from './helpers';

// Everything stands on whole pixels, so the picture can be compared to the pixel.
const card = (shapes: string) =>
  `<div id="target" style="width: 200px; height: 120px; background: teal; color: rgb(200, 0, 0)">
     <svg width="200" height="120" style="display: block">${shapes}</svg>
   </div>`;
const sheet = (parts: string, attributes = '') => `<svg width="0" height="0" style="position: absolute" ${attributes}>${parts}</svg>`;
const hiddenSheet = (parts: string) => `<svg style="display: none">${parts}</svg>`;

const ICON = '<symbol id="icon"><rect fill="currentColor" width="30" height="30"/></symbol>';
const GRADIENT = '<linearGradient id="gradient"><stop stop-color="lime"/></linearGradient>';
const CLIP = '<clipPath id="clip"><rect width="200" height="20"/></clipPath>';
const MASK = '<mask id="mask"><rect width="200" height="20" fill="white"/></mask>';
const icons = (link: string) => `<use ${link}="#icon" x="5" y="5"/><use ${link}="#icon" x="45" y="5" color="orange"/>`;

const looks: Record<string, string> = {
  'icons from a sheet': sheet(ICON) + card(icons('href')),
  'icons from a sheet with display: none': hiddenSheet(ICON) + card(icons('href')),
  'icons from a sheet that comes later': card(icons('href')) + sheet(ICON),
  'icons from a sheet with xlink:href': sheet(ICON) + card(icons('xlink:href')),
  'an icon with an id that is no CSS selector':
    sheet('<symbol id="1:a.b"><rect fill="currentColor" width="30" height="30"/></symbol>') + card('<use xlink:href="#1:a.b"/><use href="#1:a.b" x="40"/>'),
  'a shape and a whole SVG from elsewhere':
    sheet('<g fill="blue"><rect id="plain" width="30" height="30"/><rect id="yellow" fill="yellow" width="30" height="30"/></g>') +
    sheet('<rect fill="currentColor" width="10" height="10"/>', 'id="whole" viewBox="0 0 10 10"') +
    card('<use href="#plain" fill="orange"/><use href="#yellow" fill="orange" x="40"/><use href="#whole" x="80" width="30" height="30"/>'),
  'gradients, a pattern, a clip path, a mask, a filter and a marker from another SVG':
    sheet(`${GRADIENT}${CLIP}${MASK}<radialGradient id="radial"><stop stop-color="blue"/></radialGradient>
      <pattern id="pattern" width="10" height="10" patternUnits="userSpaceOnUse"><rect width="5" height="5" fill="orange"/></pattern>
      <filter id="filter"><feFlood flood-color="yellow"/></filter>
      <marker id="marker" markerWidth="4" markerHeight="4" refY="2" viewBox="0 0 4 4"><rect width="4" height="4" fill="blue"/></marker>`) +
    `<style>.filter { filter: url(#filter) }</style>` +
    card(`<rect x="10" y="10" width="20" height="30" fill="url(#gradient)"/><rect x="40" y="10" width="20" height="30" fill="url(#pattern)"/>
      <rect x="70" y="10" width="20" height="30" fill="lime" clip-path="url(#clip)"/><rect x="100" y="10" width="20" height="30" fill="lime" mask="url(#mask)"/>
      <rect x="130" y="10" width="20" height="30" fill="none" stroke="url(#radial)" stroke-width="4"/>
      <rect x="100" y="60" width="50" height="50" class="filter"/><path d="M20 80H40" stroke="orange" stroke-width="10" marker-end="url(#marker)"/>`),
  // Browsers don't paint with these.
  'a gradient, a clip path and a mask from a hidden SVG':
    hiddenSheet(GRADIENT + CLIP + MASK) +
    card(`<rect width="30" height="30" fill="url(#gradient)"/><rect x="40" width="30" height="30" fill="lime" clip-path="url(#clip)"/>
      <rect x="80" width="30" height="30" fill="lime" mask="url(#mask)"/>`),
  // These take over colours from around them, not from where they are used.
  'a gradient and a pattern with the colours around them':
    `<div style="color: lime">${sheet(`<linearGradient id="gradient"><stop stop-color="currentColor"/></linearGradient>
      <g fill="blue"><pattern id="pattern" width="10" height="10" patternUnits="userSpaceOnUse"><rect width="5" height="5"/></pattern></g>`)}</div>` +
    card('<rect width="30" height="30" fill="url(#gradient)"/><rect x="40" width="30" height="30" fill="url(#pattern)"/>'),
  'a mask and a gradient with sizes in percent':
    `<svg width="100" height="50" viewBox="0 0 200 100" style="position: absolute; top: 200px">
      <mask id="mask"><rect width="50%" height="100%" fill="white"/></mask>
      <linearGradient id="gradient" gradientUnits="userSpaceOnUse" x2="100%"><stop offset="0.5" stop-color="orange"/><stop offset="0.5" stop-color="blue"/></linearGradient>
    </svg>` + card('<rect width="200" height="50" fill="lime" mask="url(#mask)"/><rect y="60" width="200" height="50" fill="url(#gradient)"/>'),
  'an icon made of another icon and a gradient made from another gradient':
    sheet(`${ICON}${GRADIENT}<linearGradient id="same" href="#gradient"/>
      <symbol id="both"><use href="#icon"/><rect x="40" width="30" height="30" fill="url(#same)"/></symbol>`) + card('<use href="#both"/><use href="#both" y="40" color="orange"/>'),
  'an icon with its own gradient':
    sheet(`<symbol id="own">${GRADIENT}<rect width="30" height="30" fill="url(#gradient)"/></symbol>`) + card('<use href="#own"/><use href="#own" x="40"/>'),
  'an id that is used twice, first outside': sheet(ICON) + card(`<symbol id="icon"><rect fill="blue" width="10" height="10"/></symbol>${icons('href')}`),
  'an id that is used twice, first inside': card(`<symbol id="icon"><rect fill="blue" width="10" height="10"/></symbol>${icons('href')}`) + sheet(ICON),
  'parts that a style sheet colours':
    `<style>.line { fill: lime; opacity: 0.5 } .stop { stop-color: yellow }</style>` +
    sheet(`<style>.fill { fill: orange }</style><symbol id="styled"><rect class="fill" width="30" height="30"/><rect class="line" x="40" width="30" height="30"/><rect x="80" width="30" height="30"/></symbol>
      <linearGradient id="gradient"><stop class="stop"/></linearGradient>`) +
    card('<use href="#styled"/><use href="#styled" y="40" fill="blue"/><rect y="80" width="30" height="30" fill="url(#gradient)"/>'),
  'a filter on the whole SVG':
    sheet('<filter id="filter"><feFlood flood-color="yellow"/></filter>') +
    '<div id="target" style="width: 200px; height: 120px; background: teal"><svg width="50" height="50" style="filter: url(#filter)"><rect width="50" height="50"/></svg></div>',
  'icons in a hidden SVG and in one that is shown':
    sheet(ICON + GRADIENT) +
    `<div id="target" style="width: 200px; height: 120px; background: teal; color: orange">
      <svg style="display: none"><use href="#icon"/><rect fill="url(#gradient)"/></svg>
      <svg width="200" height="60" style="display: block"><use href="#icon"/><rect x="40" width="30" height="30" fill="url(#gradient)"/></svg>
    </div>`,
  // An extra element in a row would push its cells aside.
  'icons in a table row':
    sheet(ICON + GRADIENT) +
    `<style>td { width: 50px; height: 40px; padding: 0; background: teal; color: orange } td svg { display: block }</style>
     <table style="border-collapse: collapse"><tr id="target"><td><svg width="30" height="30"><use href="#icon"/></svg></td>
       <td><svg width="30" height="30"><rect width="30" height="30" fill="url(#gradient)"/></svg></td></tr></table>`,
};

for (const [name, html] of Object.entries(looks)) {
  test(`looks the same as on screen: ${name}`, async ({ render, page }) => {
    await expectSameLook(page, await render(html));
  });
}

test('looks the same as on screen: an icon in a scrolled element', async ({ render, page }) => {
  const target = await render(
    `${sheet(ICON)}<div id="target" style="width: 200px; height: 100px; overflow: auto; background: teal; color: orange">
      <svg width="180" height="300" style="display: block"><use href="#icon" y="40"/></svg>
    </div>`
  );
  await target.evaluate((element) => element.scrollTo({ top: 25, behavior: 'instant' }));
  await expectSameLook(page, target);
});

test('looks the same as on screen: an icon from a sheet in the same shadow root', async ({ render, page }) => {
  await render(sheet('<symbol id="icon"><rect fill="blue" width="50" height="50"/></symbol>') + '<div id="host"></div>');
  await page.locator('#host').evaluate((host, html) => void (host.attachShadow({ mode: 'open' }).innerHTML = html), sheet(ICON) + card(icons('href')));
  await expectSameLook(page, page.locator('#target'));
});

for (const link of ['href', 'xlink:href']) {
  test(`copies only the icons that are used, and each of them once (${link})`, async ({ render, page }) => {
    const target = await render(
      sheet(ICON + '<symbol id="unused"><rect width="30" height="30"/></symbol>') +
        `<div id="target">${`<svg width="30" height="30"><use ${link}="#icon"/></svg>`.repeat(5)}</div>`
    );
    await page.evaluate(() => {
      // The picture is written down as text before it is drawn.
      const write = XMLSerializer.prototype.serializeToString;
      XMLSerializer.prototype.serializeToString = function (node) {
        const ids = [...(node as Element).querySelectorAll('symbol')].map(({ id }) => id);
        Object.assign(window, { ids });
        return write.call(this, node);
      };
    });
    const run = await shatter(target);
    await run.canvas();
    expect(await page.evaluate(() => (window as unknown as { ids: string[] }).ids)).toEqual(['icon']);
  });
}

test('an icon from a separate file does not stop the effect', async ({ render }) => {
  const run = await shatter(await render(card('<use xlink:href="/image.svg#icon"/>')));
  await run.canvas();
  await run.reset();
});
