// Adds the RBU Community Discord button using the game's own menu styling.
(() => {
  const URL_RBU = 'https://discord.gg/6FApaMg9sV';
  const at = (el, box) => ['left', 'top', 'width', 'height'].forEach((k, i) => {
    if (box[i] !== null) el.style[k] = `calc(var(--rbc-gp)*${box[i]})`;
  });
  const open = e => {
    e.preventDefault(); e.stopPropagation();
    window.open(URL_RBU, '_blank', 'noopener');
  };
  const copy = el => {
    const c = el.cloneNode(true);
    ['id', 'data-act'].forEach(n => c.removeAttribute(n));
    c.setAttribute('data-rbu', '');
    c.addEventListener('click', open);
    return c;
  };
  function build() {
    // Title screen: three buttons in one row.
    const title = document.querySelector('a.rbc-ui-btn.discord:not([data-rbu])');
    if (title && !title.parentElement.querySelector('[data-rbu]')) {
      const app = [...title.parentElement.querySelectorAll('.rbc-ui-btn')].find(b => b.textContent.includes('GET THE APP'));
      const mine = copy(title);
      mine.href = URL_RBU;
      mine.textContent = 'RBU DISCORD';
      title.textContent = "TFM'S PROJECT";
      title.style.fontSize = mine.style.fontSize = '75%';
      title.after(mine);
      if (app) { at(title, [58, null, 112, null]); at(mine, [184, null, 112, null]); at(app, [310, null, 112, null]); }
      else { at(title, [119, null, 112, null]); at(mine, [249, null, 112, null]); }
    }
    // Main menu: split the Discord tile into two tiles.
    const tile = document.getElementById('rbh-discord');
    if (tile && !tile.parentElement.querySelector('[data-rbu]')) {
      const mine = copy(tile);
      for (const [el, big, sub] of [[tile, "TFM'S NEW PROJECT", 'DISCORD'], [mine, 'RBU COMMUNITY', 'DISCORD']]) {
        const b = el.querySelector('.rbh-big'), s = b && b.nextElementSibling;
        if (b) { b.textContent = big; b.style.fontSize = '70%'; }
        if (s) s.textContent = sub;
      }
      at(tile, [null, 140, null, 40]); at(mine, [null, 184, null, 40]);
      tile.after(mine);
    }
    // Credits page.
    const credit = document.querySelector('button[data-act="discord"]:not(#rbh-discord)');
    if (credit && !credit.parentElement.querySelector('[data-rbu]')) {
      const mine = copy(credit);
      mine.textContent = 'RBU DISCORD';
      credit.textContent = "TFM'S PROJECT";
      credit.style.fontSize = mine.style.fontSize = '75%';
      at(mine, [252, 232, 100, 30]);
      credit.before(mine);
    }
  }
  const start = () => {
    if (!document.body) return setTimeout(start, 200);
    build();
    new MutationObserver(build).observe(document.body, {childList: true, subtree: true});
  };
  start();
})();
