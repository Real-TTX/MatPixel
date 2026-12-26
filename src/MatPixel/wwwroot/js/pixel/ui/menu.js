/* A menu at a button or at the pointer. Entries: { command } (commands.js), { text, icon, run, checked, toggle, href, small, can }, { text, icon, items: [ … ] } for a menu in the
   menu, { heading } or '-'. Arrow keys, Home, End and Escape work; a click beside it closes it. One menu is open at a time. A menu in the menu opens beside it, on a phone in its place. */
import { el, icon } from './dom.js';
import { COMMANDS, keyText, run } from './commands.js';
import { t } from './texts.js';

let open = null;      // { app, home, anchor, away, levels: [{ node, item }] }
const phone = () => matchMedia('(max-width: 759px)').matches;
const GAP = 8;

export function closeMenu(back = false) {
  if (!open) { return; }
  const { levels, anchor, away } = open;
  open = null;
  document.removeEventListener('pointerdown', away, true);
  for (const { node } of levels) { node.remove(); }
  anchor?.setAttribute('aria-expanded', 'false');
  if (back) { anchor?.focus({ preventScroll: true }); }
}

/** Closes the menus in the menu down to a level. */
function closeTo(depth) {
  while (open && open.levels.length > depth + 1) { const { node, item } = open.levels.pop(); node.remove(); item?.setAttribute('aria-expanded', 'false'); }
  // on a phone the one below was hidden
  if (open) { open.levels[depth].node.hidden = false; }
}

function entry(item, depth) {
  const { app } = open;
  if (item === '-') { return el('div.mp-menu__line', { role: 'separator' }); }
  if (item.heading) { return el('div.mp-menu__heading', { role: 'presentation' }, item.heading); }
  const command = item.command && COMMANDS[item.command], checked = command?.checked ? command.checked(app) : item.checked, toggle = command?.checked || item.toggle;
  const text = item.text || t(command.text), keys = command ? keyText(item.command) : '';
  const inner = [item.picture || icon(command ? command.icon : item.icon), el('span.mp-menu__text', {}, text, item.small && el('small', {}, item.small)), keys && el('kbd', {}, keys), checked && icon('check'), item.items && icon('chevron-right')];
  if (item.href) { return el('a.mp-menu__item', { role: 'menuitem', href: item.href, tabIndex: -1 }, inner); }
  const act = () => {
    if (item.items) { inside(node, item, depth, true); return; }
    closeMenu(true);
    if (command) { run(app, item.command); } else { item.run?.(); }
  };
  const node = el('button.mp-menu__item', {
    role: checked === undefined ? 'menuitem' : toggle ? 'menuitemcheckbox' : 'menuitemradio', 'aria-checked': checked === undefined ? null : String(checked), 'aria-haspopup': item.items ? 'menu' : null, 'aria-expanded': item.items ? 'false' : null,
    tabIndex: -1, disabled: command ? !command.can(app) : item.can === false, onclick: act
  }, inner);
  // a mouse opens it by resting on it, and closes it by going to another entry
  node.addEventListener('pointerenter', e => {
    if (e.pointerType !== 'mouse' || phone()) { return; }
    clearTimeout(open?.wait);
    if (open) { open.wait = setTimeout(() => { if (!open || !node.isConnected) { return; } if (item.items) { inside(node, item, depth, false); } else { closeTo(depth); } }, 120); }
  });
  if (item.items) { node.addEventListener('keydown', e => { if (e.key === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); inside(node, item, depth, true); } }); }
  return node;
}

const choices = node => [...node.querySelectorAll('.mp-menu__item:not(:disabled)')];

/** One menu, not yet at its place. */
function make(items, label, depth) {
  const node = el('div.mp-menu', { role: 'menu', 'aria-label': label });
  node.append(...items.filter(Boolean).map(i => entry(i, depth)));
  node.addEventListener('keydown', e => {
    const all = choices(node), i = all.indexOf(document.activeElement);
    const to = { ArrowDown: (i + 1) % all.length, ArrowUp: (i - 1 + all.length) % all.length, Home: 0, End: all.length - 1 }[e.key];
    if (to !== undefined) { all[to]?.focus(); } else if ((e.key === 'ArrowLeft' || e.key === 'Escape') && depth) { const { item } = open.levels[depth]; closeTo(depth - 1); item.focus(); } else if (e.key === 'Escape' || e.key === 'Tab') { closeMenu(true); } else { return; }
    e.preventDefault(); e.stopPropagation();
  });
  open.home.append(node);
  return node;
}

const put = (node, x, y) => {
  node.style.setProperty('left', `${Math.max(GAP, Math.min(innerWidth - node.offsetWidth - GAP, x))}px`);
  node.style.setProperty('top', `${Math.max(GAP, Math.min(innerHeight - node.offsetHeight - GAP, y))}px`);
};

function inside(item, { text, items }, depth, focus) {
  const there = open.levels[depth + 1];
  if (there?.item === item) { if (focus) { choices(there.node)[0]?.focus({ preventScroll: true }); } return; }
  closeTo(depth);
  if (phone()) {
    // in the same place, with a way back
    const before = open.levels[depth].node, r = before.getBoundingClientRect(), node = make(items, text, depth + 1);
    node.prepend(el('button.mp-menu__item.mp-menu__back', { role: 'menuitem', tabIndex: -1, onclick: () => { closeTo(depth); item.focus(); } }, icon('chevron-left'), el('span.mp-menu__text', {}, text)), el('div.mp-menu__line', { role: 'separator' }));
    put(node, r.left, r.top);
    before.hidden = true;
    open.levels.push({ node, item });
    choices(node)[0]?.focus({ preventScroll: true });
    return;
  }
  const node = make(items, text, depth + 1), r = item.getBoundingClientRect(), w = node.offsetWidth;
  put(node, r.right + w + GAP <= innerWidth ? r.right - 2 : r.left - w + 2, r.top - 6);
  item.setAttribute('aria-expanded', 'true');
  open.levels.push({ node, item });
  if (focus) { choices(node)[0]?.focus({ preventScroll: true }); }
}

/** at: { x, y } on the page instead of at the button. */
export function openMenu(app, anchor, items, { label, end = false, at = null } = {}) {
  const again = open && open.anchor === anchor && !at;
  closeMenu();
  if (again) { return; }
  open = { app, home: document.querySelector('.mp-ed'), anchor: at ? null : anchor, levels: [], away: null };
  const node = make(items, label || anchor.getAttribute('aria-label'), 0);
  open.levels.push({ node, item: null });
  if (at) { put(node, at.x, at.y); } else {
    const a = anchor.getBoundingClientRect(), h = node.offsetHeight;
    put(node, end ? a.right - node.offsetWidth : a.left, a.bottom + GAP + h <= innerHeight - GAP ? a.bottom + GAP : a.top - GAP - h);
    anchor.setAttribute('aria-expanded', 'true');
  }
  const away = e => { if (open && !open.levels.some(l => l.node.contains(e.target)) && !open.anchor?.contains(e.target)) { closeMenu(); } };
  document.addEventListener('pointerdown', away, true);
  open.away = away;
  choices(node)[0]?.focus({ preventScroll: true });
}
