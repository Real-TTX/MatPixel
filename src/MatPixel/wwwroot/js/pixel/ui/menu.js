/* A menu at a button. Entries: { command } (commands.js), { text, icon, run, checked, toggle, href, small }, { heading } or '-'. Arrow keys, Home, End and Escape work;
   a click beside it closes it. One menu is open at a time. */
import { el, icon } from './dom.js';
import { COMMANDS, keyText, run } from './commands.js';
import { t } from './texts.js';

let open = null;

export function closeMenu(back = false) {
  if (!open) { return; }
  const { node, anchor, away } = open;
  open = null;
  document.removeEventListener('pointerdown', away, true);
  node.remove();
  anchor.setAttribute('aria-expanded', 'false');
  if (back) { anchor.focus({ preventScroll: true }); }
}

function entry(app, item) {
  if (item === '-') { return el('div.mp-menu__line', { role: 'separator' }); }
  if (item.heading) { return el('div.mp-menu__heading', { role: 'presentation' }, item.heading); }
  const command = item.command && COMMANDS[item.command];
  const text = command ? t(command.text) : item.text, keys = command ? keyText(item.command) : '';
  const act = () => { closeMenu(true); if (command) { run(app, item.command); } else { item.run?.(); } };
  const inner = [item.picture || icon(command ? command.icon : item.icon), el('span.mp-menu__text', {}, text, item.small && el('small', {}, item.small)), keys && el('kbd', {}, keys), item.checked && icon('check')];
  return item.href ? el('a.mp-menu__item', { role: 'menuitem', href: item.href, tabIndex: -1 }, inner)
    : el('button.mp-menu__item', { role: item.checked === undefined ? 'menuitem' : item.toggle ? 'menuitemcheckbox' : 'menuitemradio', 'aria-checked': item.checked === undefined ? null : String(item.checked), tabIndex: -1, disabled: command ? !command.can(app) : false, onclick: act }, inner);
}

export function openMenu(app, anchor, items, { label, end = false } = {}) {
  const again = open && open.anchor === anchor;
  closeMenu();
  if (again) { return; }
  const node = el('div.mp-menu', { role: 'menu', 'aria-label': label || anchor.getAttribute('aria-label') }, items.filter(Boolean).map(i => entry(app, i)));
  anchor.closest('.mp-ed').append(node);
  const a = anchor.getBoundingClientRect(), gap = 8;
  const w = node.offsetWidth, h = node.offsetHeight;
  const x = end ? a.right - w : a.left;
  node.style.setProperty('left', `${Math.max(gap, Math.min(innerWidth - w - gap, x))}px`);
  node.style.setProperty('top', `${a.bottom + gap + h <= innerHeight - gap ? a.bottom + gap : Math.max(gap, a.top - gap - h)}px`);
  anchor.setAttribute('aria-expanded', 'true');
  const choices = () => [...node.querySelectorAll('.mp-menu__item:not(:disabled)')];
  const away = e => { if (!node.contains(e.target) && !anchor.contains(e.target)) { closeMenu(); } };
  node.addEventListener('keydown', e => {
    const all = choices(), i = all.indexOf(document.activeElement);
    const to = { ArrowDown: (i + 1) % all.length, ArrowUp: (i - 1 + all.length) % all.length, Home: 0, End: all.length - 1 }[e.key];
    if (to !== undefined) { all[to].focus(); } else if (e.key === 'Escape') { closeMenu(true); } else if (e.key === 'Tab') { closeMenu(true); } else { return; }
    e.preventDefault(); e.stopPropagation();
  });
  document.addEventListener('pointerdown', away, true);
  open = { node, anchor, away };
  choices()[0]?.focus({ preventScroll: true });
}
