// The site's icon, public/favicon.svg, in the other forms browsers ask for:
//
//   public/favicon.ico            16, 32 and 48 pixels, for browsers that don't take the SVG,
//                                 and for anything that just asks for /favicon.ico
//   public/apple-touch-icon.png   180 pixels, for an iPhone's or iPad's home screen
//
//   npm run icons                 after changing the SVG
//
// The links to them are in src/layouts/Base.astro. Sharp comes with Astro.
import { readFile, writeFile } from 'node:fs/promises';
import sharp from 'sharp';

const at = (name) => new URL(`../public/${name}`, import.meta.url);
const svg = await readFile(at('favicon.svg'), 'utf8');
const draw = (source, size) => sharp(Buffer.from(source), { density: 72 * size / 16 }).resize(size, size).png().toBuffer();

// An .ico is a list of pictures: a 6-byte head, 16 bytes about each, then the pictures, here as PNGs.
const sizes = [16, 32, 48];
const pictures = await Promise.all(sizes.map((size) => draw(svg, size)));
const head = Buffer.alloc(6 + 16 * sizes.length);
head.writeUInt16LE(1, 2);
head.writeUInt16LE(sizes.length, 4);
let offset = head.length;
sizes.forEach((size, i) => {
  const e = 6 + 16 * i;
  head.writeUInt8(size, e);
  head.writeUInt8(size, e + 1);
  head.writeUInt16LE(1, e + 4);
  head.writeUInt16LE(32, e + 6);
  head.writeUInt32LE(pictures[i].length, e + 8);
  head.writeUInt32LE(offset, e + 12);
  offset += pictures[i].length;
});
await writeFile(at('favicon.ico'), Buffer.concat([head, ...pictures]));

// iOS rounds the corners itself, so the background fills the square, and the letters stand a little further in.
const [, paper] = svg.match(/<rect[^>]*fill="(#[0-9a-f]+)"/i);
const letters = svg.match(/<path[\s\S]*<\/svg>/)[0].replace('</svg>', '');
await writeFile(at('apple-touch-icon.png'), await draw(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="-2 -2 20 20"><rect x="-2" y="-2" width="20" height="20" fill="${paper}"/>${letters}</svg>`, 180));
console.log('wrote public/favicon.ico and public/apple-touch-icon.png');
