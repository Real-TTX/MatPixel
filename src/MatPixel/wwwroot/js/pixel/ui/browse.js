/* The dialogs "Open" and "Save as" when there are places besides this computer: the places at the left, the pictures of one of them at the right. */
import { el, icon, later } from './dom.js';
import { dialog, field } from './dialog.js';
import { language, number, t } from './texts.js';

const { MatUi } = window;
const COMPUTER = 'computer', KEEP = 'mp-place', PAGE = 60;
const ICONS = { server: 'server', cloud: 'cloud', photo: 'image' };
const remembered = () => { try { return localStorage.getItem(KEEP); } catch { return null; } };
const remember = id => { try { localStorage.setItem(KEEP, id); } catch { /* private window */ } };
const day = text => { const date = new Date(text); return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString(language(), { day: 'numeric', month: 'short', year: date.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' }); };

/** The list of the places, this computer last: { node, show(id) }. */
function placeList(places, choose, web) {
  const all = [...places.map(p => ({ id: p.id, text: p.name, mark: web ? 'image' : ICONS[p.kind] || 'folder', state: p.state })), { id: COMPUTER, text: t('Js.Place.Computer'), mark: 'monitor', state: 'ok' }];
  const buttons = all.map(p => el('button.mp-place', { 'data-place': p.id, onclick: () => choose(p.id) }, icon(p.mark), el('span', {}, p.text), p.state !== 'ok' && icon('alert')));
  return { node: el('div.mp-places', { role: 'group', 'aria-label': t('Js.Place.Label') }, buttons), show: id => buttons.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.place === id))) };
}

/** What lies in one place: folders one can go into and pictures. choose(key) takes a picture; without it only the folders count (where to save). */
function shelf(app, { choose = null } = {}) {
  const way = el('nav.mp-shelf__way', { 'aria-label': t('Js.Place.Way') }), grid = el('div.mp-shelf__grid'), note = el('div.mp-shelf__note', { role: 'status', hidden: true }), end = el('div.mp-shelf__end');
  const list = el('div.mp-shelf__list', {}, grid, note, end);
  const search = el('input.mat-input', { type: 'search', placeholder: t('Js.Place.Search'), 'aria-label': t('Js.Place.Search'), autocomplete: 'off', enterKeyHint: 'search', oninput: () => { later300(); }, onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); later300.now(); } } });
  const later300 = later(300, () => load());
  let place = null, folder = '', count = 0, total = 0, turn = 0, busy = false;

  const say = (text, button = null) => { note.replaceChildren(...[text && el('p', {}, text), button].filter(Boolean)); note.hidden = false; };
  const go = key => { folder = key; search.value = ''; load(); };

  function tile(item) {
    const isFolder = item.kind === 'folder', mark = icon(isFolder ? 'folder' : 'image');
    const face = item.picture ? el('img', { src: app.places.picture(place.id, item.key, item.picture), alt: '', loading: 'lazy', decoding: 'async', draggable: false, onerror: e => e.target.replaceWith(mark) }) : mark;
    const small = isFolder ? (Number.isFinite(item.count) ? number(item.count) : '') : day(item.changed);
    return el(`button.mp-file${isFolder ? '.mp-file--folder' : ''}`, { title: item.name, onclick: () => (isFolder ? go(item.key) : choose(item)) }, el('span.mp-file__face', {}, face), el('span.mp-file__name', {}, item.name.replace(/\.matpixel$/i, '')), small && el('small', {}, small));
  }

  async function load(more = false) {
    if (more && (busy || count >= total)) { return; }
    const now = more ? turn : ++turn;
    busy = true;
    if (!more) { count = 0; total = 0; note.hidden = true; list.setAttribute('aria-busy', 'true'); }
    try {
      const told = await app.places.items(place.id, { folder, q: search.value.trim(), offset: count, limit: PAGE });
      if (now !== turn) { return; }
      const items = told.items.filter(i => typeof i.key === 'string' && typeof i.name === 'string' && (choose || i.kind === 'folder'));
      if (!more) {
        grid.replaceChildren(); list.scrollTop = 0;
        const steps = [{ key: '', name: place.name }, ...(told.way || [])];
        way.replaceChildren(...steps.flatMap((s, i) => [i > 0 && icon('chevron-right'), i === steps.length - 1 ? el('span', { 'aria-current': 'true' }, s.name) : el('button', { onclick: () => go(s.key) }, s.name)]).filter(Boolean));
        way.hidden = steps.length < 2 && !place.folders;
      }
      grid.append(...items.map(tile));
      count += told.items.length; total = told.items.length ? told.total : count;
      if (!grid.children.length) { say(search.value.trim() ? t('Js.Place.Nothing') : choose ? t('Js.Place.Empty') : t('Js.Place.NoFolders')); }
    } catch (e) {
      if (now !== turn) { return; }
      if (!more) { grid.replaceChildren(); }
      const signin = e.message === 'signin';
      say(e.told || (signin ? t('Js.Place.SignIn', place.name) : t('Js.Place.Away', place.name)),
        signin && app.host ? el('button.mat-btn.mat-btn--secondary', { onclick: () => app.host.show('settings') }, icon('settings'), t('Js.Menu.Settings')) : signin ? el('a.mat-btn.mat-btn--secondary', { href: '/Account/Login?returnUrl=%2FEditor' }, icon('login'), t('Js.Menu.SignIn')) : el('button.mat-btn.mat-btn--secondary', { onclick: () => load() }, icon('refresh'), t('Js.Place.Again')));
    } finally { if (now === turn) { busy = false; list.removeAttribute('aria-busy'); near(); } }
  }

  // the next ones come when the end is nearly in sight
  const near = () => { if (!busy && count < total && end.getBoundingClientRect().top < list.getBoundingClientRect().bottom + 300) { load(true); } };
  list.addEventListener('scroll', near, { passive: true });

  return {
    node: el('div.mp-shelf', {}, el('div.mp-shelf__head', {}, way, choose && search), list),
    get folder() { return folder || null; },
    show(next) { place = next; folder = ''; search.value = ''; search.hidden = !next.search; grid.replaceChildren(); way.replaceChildren(); return load(); }
  };
}

/** "Open" with the places. computer(): the way to the files of this computer. at: the place it begins with. */
export function openFrom(app, { asLayer = false, at = null, computer, open }) {
  const places = app.places.list;
  let node = null;
  const files = shelf(app, {
    choose: async item => {
      if (node.classList.contains('is-busy')) { return; }
      node.classList.add('is-busy');
      try { const read = await app.places.open(current, [item.key]); MatUi.dialog.close(node, 'ok'); await open(read); } catch (e) { node.classList.remove('is-busy'); open([], [{ name: item.name, reason: e.message, told: e.told }]); }
    }
  });
  let current = null;
  const choose = id => {
    if (id === COMPUTER) { MatUi.dialog.close(node, 'other'); computer(); return; }
    current = id; remember(id); list.show(id); files.show(places.find(p => p.id === id));
  };
  const list = placeList(places, choose, app.places.kind === 'web');
  // a finger would only get the keyboard of the screen
  if (matchMedia('(pointer: coarse)').matches) { list.node.firstChild.setAttribute('autofocus', ''); }
  node = dialog({ title: asLayer ? t('Js.Cmd.AddImage') : t('Js.Cmd.Open'), mark: asLayer ? 'image-plus' : 'folder-open', size: 'xl', body: el('div.mp-browse', {}, list.node, files.node) });
  node.classList.add('mp-dialog--browse');
  choose((places.find(p => p.id === at) || places.find(p => p.id === remembered()) || places[0]).id);
}

/** "Save as" with the places: { place (null: this computer), name, folder }, or null when somebody changed their mind. only: which places count. */
export function saveTo(app, name, { only = () => true, computer = true } = {}) {
  const places = app.places.saving.filter(only);
  return new Promise(resolve => {
    const title = el('input', { value: name, maxLength: 120, autocomplete: 'off', placeholder: t('Js.Picture.Untitled') });
    const folders = shelf(app), box = el('div.mp-folder', { hidden: true }, el('span.mat-label', {}, t('Js.Place.Folder')), folders.node);
    let current = null, answer = null;
    const choose = id => {
      current = id; list.show(id);
      const place = places.find(p => p.id === id);
      box.hidden = !place?.folders;
      if (place?.folders) { folders.show(place); }
    };
    const list = placeList(places, choose, app.places.kind === 'web');
    if (!computer) { list.node.lastChild.remove(); }
    const node = dialog({
      title: t('Js.Cmd.SaveAs'), mark: 'save-as', ok: t('Js.Cmd.Save'), size: '',
      body: el('div.mp-form', {}, field(t('Js.Picture.Name'), title), el('div', {}, el('span.mat-label', {}, t('Js.Place.Label')), list.node), box),
      submit: () => { remember(current); answer = { place: current === COMPUTER ? null : current, name: title.value.trim() || name, folder: current === COMPUTER ? null : folders.folder }; return ''; },
      closed: () => resolve(answer)
    });
    node.classList.add('mp-dialog--save');
    const last = remembered();
    choose((computer && last === COMPUTER) ? COMPUTER : (places.find(p => p.id === last) || places[0]).id);
    title.focus(); title.select();
  });
}
