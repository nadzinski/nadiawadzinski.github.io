// A post's contents where there's no room for them beside the text (below
// 1300px; wider than that, see ContentsRail.astro). ContentsMenu.astro has the
// markup, contents.css the looks.
//
// The site's header gets a Contents button. Once the post's title has scrolled
// off the top, a bar comes in with the name of the section being read. Either
// one drops the list of sections, with that section marked and "Top of the
// post" always in view at its head. The list closes on a pick, a tap elsewhere,
// Escape, or its handle, tapped or pushed up: the notes' panel upside down.
//
// Without JavaScript, or in the side-by-side editor, the page keeps the plain
// list under the title (nav.toc).

const NARROW = matchMedia('(max-width: 1299.98px)');
const CALM = matchMedia('(prefers-reduced-motion: reduce)');
const root = document.documentElement;

/** Glide to a place in the post. Until it's reached, <html data-gliding> tells BackToTop.astro that this isn't the reader scrolling. */
function glide(go: (behavior: ScrollBehavior) => void) {
  root.toggleAttribute('data-gliding', true);
  go(CALM.matches ? 'instant' : 'smooth');
  let last = -1, still = 0;
  const watch = () => {
    still = scrollY === last ? still + 1 : 0;
    last = scrollY;
    if (still > 10) root.removeAttribute('data-gliding'); else requestAnimationFrame(watch);
  };
  requestAnimationFrame(watch);
}

export function contentsMenu(bar: HTMLElement, header: HTMLElement, opener: HTMLButtonElement) {
  if (window.name === 'side-by-side') { root.classList.remove('js-contents'); return; }
  const title = document.querySelector<HTMLElement>('h1')!;
  const name = bar.querySelector<HTMLElement>('.contents-now')!;
  const barDrop = bar.querySelector<HTMLElement>('.contents-drop')!;
  const headings = [...barDrop.querySelectorAll<HTMLAnchorElement>('a[href^="#"]:not(.contents-top)')].map((a) => document.getElementById(decodeURIComponent(a.hash.slice(1))));
  /** The section being read: the last whose heading has passed a third of the way down the screen; -1 above the first. */
  const current = () => headings.findLastIndex((h) => h && h.getBoundingClientRect().top < innerHeight * .3);

  function menu(button: HTMLButtonElement, drop: HTMLElement) {
    const scroll = drop.querySelector<HTMLElement>('.contents-scroll')!, grip = drop.querySelector<HTMLElement>('.contents-grip')!;
    const links = [...drop.querySelectorAll<HTMLAnchorElement>('a')];
    let open = false;
    /** The last name fades while there's more to scroll to. */
    const more = () => scroll.toggleAttribute('data-more', scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight > 6);
    const show = () => {
      open = true;
      drop.inert = false;
      drop.style.transform = '';
      drop.dataset.open = 'true';
      button.setAttribute('aria-expanded', 'true');
      root.toggleAttribute('data-contents-open', true);
      const at = links[current() + 1]; // (the first link is the top of the post)
      links.forEach((a) => (a === at && !a.matches('.contents-top') ? a.setAttribute('aria-current', 'true') : a.removeAttribute('aria-current')));
      scroll.scrollTop = at.matches('.contents-top') ? 0 : at.offsetTop - scroll.clientHeight / 2 + 20;
      more();
    };
    const close = () => {
      if (!open) return;
      open = false;
      drop.inert = true;
      drop.style.transform = '';
      drop.dataset.open = 'false';
      button.setAttribute('aria-expanded', 'false');
      root.removeAttribute('data-contents-open');
    };
    button.addEventListener('click', () => (open ? close() : show()));
    grip.addEventListener('click', close);
    scroll.addEventListener('scroll', more, { passive: true });
    links.forEach((a, i) => a.addEventListener('click', (e) => {
      e.preventDefault();
      close();
      history.replaceState(history.state, '', i === 0 ? location.pathname + location.search : a.hash);
      glide((behavior) => (i === 0 ? scrollTo({ top: 0, behavior }) : headings[i - 1]?.scrollIntoView({ block: 'start', behavior })));
    }));
    document.addEventListener('click', (e) => {
      const at = e.target as Element;
      if (open && !drop.contains(at) && !button.contains(at)) { e.preventDefault(); close(); }
    });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && open) { close(); button.focus({ preventScroll: true }); } });
    // Push the handle up to close the list.
    let y0: number | null = null, dy = 0;
    grip.addEventListener('touchstart', (e) => { y0 = e.touches[0].clientY; dy = 0; }, { passive: true });
    grip.addEventListener('touchmove', (e) => {
      if (y0 === null) return;
      dy = Math.min(0, e.touches[0].clientY - y0);
      if (e.cancelable) e.preventDefault();
      drop.style.transition = 'none';
      drop.style.transform = `translateY(${dy}px)`;
    }, { passive: false });
    const drag = () => { drop.style.transition = ''; y0 = null; if (dy < -50) close(); else drop.style.transform = ''; };
    grip.addEventListener('touchend', drag);
    grip.addEventListener('touchcancel', drag);
    return close;
  }

  // The header's own copy of the list hangs from the header, and scrolls away with it.
  const headerDrop = barDrop.cloneNode(true) as HTMLElement;
  header.append(headerDrop);
  const closers = [menu(bar.querySelector('button')!, barDrop), menu(opener, headerDrop)];

  let waiting = false;
  const update = () => {
    waiting = false;
    const past = NARROW.matches && title.getBoundingClientRect().bottom < 48;
    if (String(past) !== bar.dataset.show) {
      bar.dataset.show = String(past);
      bar.inert = !past;
      closers.forEach((close) => close());
    }
    if (!past) return;
    const text = (headings[current()] ?? title).textContent!.trim();
    if (name.textContent !== text) name.textContent = text;
  };
  const soon = () => { if (!waiting) { waiting = true; requestAnimationFrame(update); } };
  addEventListener('scroll', soon, { passive: true });
  addEventListener('resize', soon);
  update();
  root.classList.add('contents-ready');
}
