// Community invite, shown next to the game's own Discord link.
(() => {
  const a = document.createElement('a');
  a.textContent = 'RBU Community Discord';
  a.href = 'https://discord.gg/6FApaMg9sV';
  a.target = '_blank';
  a.rel = 'noopener';
  a.style.cssText = 'position:fixed;right:4px;bottom:4px;z-index:2147483647;opacity:.75;padding:6px 8px;background:#5865f2;color:#fff;font:12px sans-serif;border-radius:4px;text-decoration:none';
  // Show only while one of the game's original Discord buttons is on screen.
  a.style.display = 'none';
  const shown = el => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
  setInterval(() => {
    const here = [...document.querySelectorAll('[data-tfm]')].some(shown);
    a.style.display = here ? 'block' : 'none';
  }, 300);
  const add = () => document.body ? document.body.append(a) : setTimeout(add, 200);
  add();
})();
// Relabel the game's original Discord buttons (the link itself is unchanged).
(() => {
  const relabel = () => {
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let t; (t = walk.nextNode());) {
      if (t.nodeValue.trim() !== 'DISCORD') continue;
      t.nodeValue = "TFM'S NEW PROJECT";
      t.parentElement.style.fontSize = '75%';
      t.parentElement.setAttribute('data-tfm', '');
    }
  };
  const start = () => {
    if (!document.body) return setTimeout(start, 200);
    relabel();
    new MutationObserver(relabel).observe(document.body, {childList: true, subtree: true, characterData: true});
  };
  start();
})();
