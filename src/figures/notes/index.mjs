// "try it! it's interactive!", in the figures' handwriting, with an arrow. It
// stands outside every interactive figure, above it or below it, wherever its
// controls are (src/components/FigureWidgets.astro). The arrow stops short of
// the frame: it points at the figure, not into it.
//
//   npm run figures notes      after changing it
//
// The orange is the palette's token colour for Alice, which global.css swaps
// for dark mode.
export const targets = ['above', 'below'];

const TEXT = "try it! it's interactive!", SIZE = 23, HEIGHT = 42;

export default async function figures({ kit, style: base }) {
  const style = kit.withStyle(base, { colors: { note: '#c4401c' } });
  return {
    'try-it': (target, id) => {
      const above = target === 'above';
      const probe = new kit.Sheet({ id: 'probe', width: 1, height: 1, style });
      const words = Math.ceil(probe.measure(TEXT, SIZE));
      const sheet = new kit.Sheet({ id, width: words + 53, height: HEIGHT, style, title: 'Try it! It’s interactive!' });
      const y = above ? 24 : 34, x = words + 16, tip = [x + 25, above ? HEIGHT - 2 : 2];
      sheet.text('words', TEXT, 3, y, { size: SIZE, anchor: 'start', tone: 'note' });
      sheet.curve('shaft', [x, y - 7], [x + 15, y - 9], [x + 25, above ? y - 3 : y - 13], tip, { tone: 'note', weight: 1.15 });
      sheet.head('head', tip, above ? Math.PI / 2 - .05 : .05 - Math.PI / 2, { tone: 'note', weight: 1.15, size: 9 });
      return sheet.render();
    },
  };
}
