/* A link to look at a picture (docs/HOST.md, "links"): whoever has it sees the picture as it was saved last. */
import { el, icon } from './dom.js';
import { dialog, field, whileAsking } from './dialog.js';
import { language, t } from './texts.js';
import { save } from './save.js';

const { MatUi } = window;
const wrong = e => e.told || ({ gone: t('Js.Share.Gone'), away: t('Js.Share.Away'), signin: t('Js.Problem.SignIn'), address: t('Js.Share.Address'), mail: t('Js.Share.MailFailed') }[e.message] || t('Js.Share.Failed'));

export async function share(app) {
  const { places, picture } = app;
  // the link shows what is saved
  if (!places.linkable(picture.file) || picture.history.revision !== picture.saved) {
    const there = places.linkable(picture.file);
    if (!await save(app, { ask: !there, only: p => p.links, computer: false }) || !places.linkable(picture.file)) { return; }
  }
  const { file } = picture;
  if (app.host?.draws('dialogs')) { await whileAsking(app, () => app.host.share(file)).catch(e => MatUi.toast(wrong(e), { tone: 'danger' })); return; }
  let link;
  try { link = await places.link(file); } catch (e) { MatUi.toast(wrong(e), { tone: 'danger' }); return; }

  const url = el('input.mat-input', { id: 'mp-link', readOnly: true, 'aria-label': t('Js.Share.Title'), onfocus: e => e.target.select() });
  const download = el('input', { type: 'checkbox', checked: link ? !!link.download : true, onchange: () => change() });
  const days = el('select', { onchange: () => change() });
  const to = el('input', { type: 'email', autocomplete: 'off', inputMode: 'email', placeholder: 'lena@example.com' });
  const made = el('div.mp-form'), mail = el('div.mp-sharerow', {}, field(t('Js.Share.MailTo'), to), el('button.mat-btn.mat-btn--secondary', { onclick: () => send() }, icon('mail'), t('Js.Share.Send')));
  const first = el('button.mat-btn.mat-btn--primary', { onclick: () => change() }, icon('link'), t('Js.Share.Create'));
  const error = el('p.mp-dialog__error', { role: 'alert', hidden: true });
  const say = text => { error.hidden = !text; error.textContent = text; };

  function show() {
    const until = link?.until && new Date(link.until), options = [['', t('Js.Share.Never')], ...[7, 30, 90, 365].map(d => [String(d), t('Js.Share.Days', d)])];
    if (until) { options.unshift(['keep', t(until > new Date() ? 'Js.Share.Until' : 'Js.Share.Ended', until.toLocaleDateString(language(), { dateStyle: 'medium' }))]); }
    if (!days.options.length || link) { const value = until ? 'keep' : ''; days.replaceChildren(...options.map(([v, text]) => el('option', { value: v }, text))); days.value = value; }
    first.hidden = !!link; made.hidden = !link; mail.hidden = !link?.mail; end.hidden = !link;
    url.value = link?.url || '';
  }
  async function run(work, button) {
    say(''); button?.classList.add('is-loading');
    try { await work(); return true; } catch (e) { console.warn('share', e); say(wrong(e)); return false; } finally { button?.classList.remove('is-loading'); }
  }
  /** The link with what is chosen; an end that stays as it is is counted in days from today. */
  const change = () => run(async () => {
    const kept = days.value === 'keep' ? Math.ceil((new Date(link.until) - Date.now()) / 86400000) : null;
    // one that has ended begins again only when somebody chooses for how long
    if (kept !== null && kept < 1) { return; }
    link = await places.setLink(file, { download: download.checked, days: days.value === 'keep' ? kept : days.value ? Number(days.value) : null });
    show();
  }, first);
  const send = () => run(async () => { await places.mailLink(file, to.value.trim(), ''); MatUi.toast(t('Js.Share.Sent', to.value.trim()), { tone: 'success' }); to.value = ''; });
  const end = el('button.mat-btn.mat-btn--danger', { onclick: () => run(async () => { await places.endLink(file); link = null; days.replaceChildren(); show(); }) }, icon('x'), t('Js.Share.End'));

  made.append(el('div.mp-sharerow', {}, url, el('button.mat-btn.mat-btn--secondary', { 'data-copy': '#mp-link' }, icon('copy'), t('Js.Share.Copy'))));
  show();
  dialog({
    title: t('Js.Cmd.Share'), mark: 'link', size: '',
    body: el('div.mp-form', {}, made, el('label.mat-switch', {}, download, el('span.mat-switch__track'), el('span', {}, t('Js.Share.Download'))), field(t('Js.Share.Valid'), days), mail, error,
      el('div.mat-btn-row.mat-btn-row--plain', {}, first, end))
  });
  days.classList.replace('mat-input', 'mat-select');
}
