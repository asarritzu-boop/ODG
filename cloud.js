(() => {
const CLIENT_ID = '576009719708-mr0abhkfiqs88hski26rfqmukt1434os.apps.googleusercontent.com', API_KEY = 'AIzaSyAIAtwOj6KzbDHoYaW57arCFdSnSf5m7aY';
const API = 'https://www.googleapis.com/drive/v3/files', UP = 'https://www.googleapis.com/upload/drive/v3/files';
const leggi = k => { try { return JSON.parse(localStorage.getItem(k)) || {}; } catch { return {}; } };
const scrivi = (k, o) => localStorage.setItem(k, JSON.stringify(o));
let token, scadenza = 0, mio = null, linkId = null, versione, modificato = false, timer;

const gis = document.createElement('script');
gis.src = 'https://accounts.google.com/gsi/client'; gis.dataset.cloud = '1';
document.head.append(gis);

function accedi() {
  if (Date.now() < scadenza) return Promise.resolve(token);
  return new Promise((ok, no) => {
    if (!window.google) return no(Error('Accesso Google non pronto: controlla la connessione e riprova.'));
    google.accounts.oauth2.initTokenClient({
      client_id: CLIENT_ID, scope: 'https://www.googleapis.com/auth/drive.file',
      callback: t => { if (t.error) return no(Error(t.error)); token = t.access_token; scadenza = Date.now() + 3300000; ok(token); },
      error_callback: () => no(Error('Accesso annullato o finestra bloccata.'))
    }).requestAccessToken();
  });
}
async function http(url, o = {}) {
  const r = await fetch(url, {cache: 'no-store', ...o});
  if (!r.ok) throw Error('Google ha risposto ' + r.status);
  return r;
}
const auth = (extra = {}) => ({Authorization: 'Bearer ' + token, ...extra});

async function chiave(codice, salt) {
  const b = await crypto.subtle.importKey('raw', new TextEncoder().encode(codice.trim().normalize()), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({name: 'PBKDF2', salt, iterations: 600000, hash: 'SHA-256'}, b, {name: 'AES-GCM', length: 256}, false, ['encrypt', 'decrypt']);
}
async function decifra(buf, codice) {
  const chiaro = await crypto.subtle.decrypt({name: 'AES-GCM', iv: buf.slice(16, 28)}, await chiave(codice, buf.slice(0, 16)), buf.slice(28));
  return JSON.parse(new TextDecoder().decode(chiaro));
}
async function sblocca(buf, id) {
  const salvati = leggi('odgCodici');
  for (const c of [salvati[id], ...Object.values(leggi('odgGruppi'))].filter(Boolean)) {
    try { return await decifra(buf, c); } catch {}
  }
  for (;;) {
    const c = prompt('Inserisci il codice del gruppo');
    if (!c) throw Error('Apertura annullata.');
    try { const d = await decifra(buf, c); salvati[id] = c; scrivi('odgCodici', salvati); return d; }
    catch { alert('Codice errato.'); }
  }
}

// Contenuto ricevuto dal Cloud: tiene solo i comandi usati dall’app
const SICURI = [/^(aggiungiSottopunto|allegaDocumento|applicaFormattazione|apriVentaglio|gestisciTabella|inserisciImmagine|inserisciLink|inserisciTabella|spostaCard|spostaSottopunto|nascondiToolbar|mostraToolbar)\([\w\s'",.-]*\);?$/,
  /^if\(confirm\('Eliminare questo (argomento|sottopunto)\?'\)\) document\.getElementById\('[\w-]+'\)\.remove\(\);?$/,
  /^event\.preventDefault\(\)$/, /^this\.style\.height='auto'; this\.style\.height=\(this\.scrollHeight\)\+'px';$/];
function pulisci(html) {
  const t = document.createElement('template'); t.innerHTML = html || '';
  t.content.querySelectorAll('script,iframe,object,embed,meta,link,base,form').forEach(e => e.remove());
  t.content.querySelectorAll('*').forEach(e => [...e.attributes].forEach(a => {
    const n = a.name.toLowerCase();
    if ((n.startsWith('on') && !SICURI.some(r => r.test(a.value.trim()))) || /^\s*javascript:/i.test(a.value)) e.removeAttribute(a.name);
  }));
  return t.innerHTML;
}
const mostra = d => applicaDati({...d, argomenti: pulisci(d.argomenti), noteGenerali: pulisci(d.noteGenerali)});

function scegli(titolo, voci) {
  return new Promise(ok => {
    const d = document.createElement('dialog'); d.dataset.cloud = '1';
    d.style.cssText = 'width:min(340px,85vw);border:0;border-radius:12px;padding:18px';
    d.append(Object.assign(document.createElement('h3'), {textContent: titolo}));
    [...voci, 'Annulla'].forEach((v, i) => {
      const b = Object.assign(document.createElement('button'), {textContent: v});
      b.style.cssText = 'display:block;width:100%;margin:8px 0;padding:11px;font-size:11pt';
      b.onclick = () => { d.remove(); ok(i < voci.length ? i : -1); };
      d.append(b);
    });
    d.oncancel = () => ok(-1);
    document.body.append(d); d.showModal();
  });
}
async function gruppo() {
  const g = leggi('odgGruppi'), nomi = Object.keys(g);
  const i = await scegli('Per quale gruppo?', [...nomi, '➕ Nuovo gruppo', ...(nomi.length ? ['🗑 Elimina un gruppo'] : [])]);
  if (i < 0) return;
  if (i < nomi.length) return [nomi[i], g[nomi[i]]];
  if (i > nomi.length) {
    const j = await scegli('Quale gruppo eliminare?', nomi);
    if (j >= 0 && confirm('Eliminare il gruppo «' + nomi[j] + '»?')) { delete g[nomi[j]]; scrivi('odgGruppi', g); }
    return gruppo();
  }
  const nome = prompt('Nome del gruppo')?.trim(); if (!nome) return;
    const codice = prompt('Codice del gruppo')?.trim();
  if (!codice) return;
  g[nome] = codice; scrivi('odgGruppi', g);
  return [nome, codice];
}
const link = id => location.origin + location.pathname + '#f=' + id;
const daiLink = id => prompt('Link di invito (copialo e invialo ai membri)', link(id));

async function salva() {
  await accedi();
  let id = null, g;
  if (mio) {
    const i = await scegli('Salva in Cloud', ['Aggiorna «' + mio.name + '» (stesso link)', 'Salva come nuovo']);
    if (i < 0) return;
    if (i === 0) { id = mio.id; const c = leggi('odgGruppi')[mio.gruppo]; if (c) g = [mio.gruppo, c]; }
  }
  if (!(g ||= await gruppo())) return;
  const name = id ? mio.name : prompt('Titolo di questo OdG', 'OdG ' + new Date().toLocaleDateString('it-IT'));
  if (!name) return;
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const dati = await crypto.subtle.encrypt({name: 'AES-GCM', iv}, await chiave(g[1], salt), new TextEncoder().encode(JSON.stringify(datiOdg())));
  mostraToast('Carico su Drive…', '#1565c0');
  const avvio = await http((id ? UP + '/' + id : UP) + '?uploadType=resumable', {method: id ? 'PATCH' : 'POST', headers: auth({'Content-Type': 'application/json'}),
    body: JSON.stringify({name, appProperties: {odg: '1', gruppo: g[0]}})});
  const file = await (await http(avvio.headers.get('Location'), {method: 'PUT', headers: auth(), body: new Blob([salt, iv, dati])})).json();
  await http(API + '/' + file.id + '/permissions', {method: 'POST', headers: auth({'Content-Type': 'application/json'}), body: JSON.stringify({role: 'reader', type: 'anyone'})});
  mio = {id: file.id, name, gruppo: g[0]};
  daiLink(file.id);
}

async function miei() {
  await accedi();
  const q = encodeURIComponent("trashed=false and appProperties has { key='odg' and value='1' }");
  const {files} = await (await http(`${API}?q=${q}&orderBy=modifiedTime desc&pageSize=100&fields=files(id,name,appProperties)`, {headers: auth()})).json();
  if (!files.length) return alert('Non hai ancora OdG nel Cloud.');
  const i = await scegli('I miei OdG', files.map(f => f.name + ' (' + f.appProperties.gruppo + ')'));
  if (i < 0) return;
  const f = files[i];
  const a = await scegli(f.name, ['Apri e modifica', 'Mostra il link']);
  if (a === 1) return daiLink(f.id);
  if (a !== 0 || !confirm('Sostituire ciò che vedi ora con questo OdG?')) return;
  mostra(await sblocca(await (await http(`${API}/${f.id}?alt=media`, {headers: auth()})).arrayBuffer(), f.id));
  mio = {id: f.id, name: f.name, gruppo: f.appProperties.gruppo};
}

// Copie dei membri, sul loro dispositivo
function db(modo, azione) {
  return new Promise((ok, no) => {
    const r = indexedDB.open('odg_cloud', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('copie');
    r.onerror = () => no(r.error);
    r.onsuccess = () => { const q = azione(r.result.transaction('copie', modo).objectStore('copie')); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); };
  });
}
const conserva = () => db('readwrite', s => s.put({versione, modificato, dati: datiOdg()}, linkId));
function segna() { if (!versione) return; modificato = true; clearTimeout(timer); timer = setTimeout(conserva, 1000); }

async function apriLink(id) {
  linkId = id;
  window.eseguiAutosave = async () => {};   // non tocca la bozza personale
  setTimeout(() => document.getElementById('autosave-banner')?.remove(), 1500);
  const copia = await db('readonly', s => s.get(id));
  let d;
  try { d = await sblocca(await (await http(`${API}/${id}?alt=media&key=${API_KEY}`)).arrayBuffer(), id); }
  catch (e) { if (!copia) throw e; d = copia.dati; alert('Non riesco a scaricare: mostro la copia salvata sul dispositivo.'); }
  let usa = d; versione = d.data;
  if (copia && copia.versione === d.data) { usa = copia.dati; modificato = copia.modificato; }
  else if (copia?.modificato) {
    if (confirm('C’è una nuova versione. Caricarla? La tua copia modificata verrà scaricata come backup.')) {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(copia.dati)], {type: 'application/json'}));
      a.download = 'mia_copia_OdG.json'; a.click();
    } else { usa = copia.dati; versione = copia.versione; modificato = true; }
  }
  mostra(usa); await conserva();
  ['input', 'click'].forEach(ev => document.getElementById('paper').addEventListener(ev, segna));
  document.addEventListener('visibilitychange', () => { if (document.hidden) conserva(); });
}

const errore = e => alert(e.message);
window.addEventListener('load', () => setTimeout(() => {
  const menu = document.getElementById('fab-items');
    menu.addEventListener('click', e => {
    if (!e.target.closest('button')) return;
    menu.style.display = 'none';
    document.getElementById('fab-toggle').innerHTML = '☰';
  });
  [['☁️ Salva in Cloud', salva], ['📂 I miei OdG', miei]].forEach(([testo, fn]) => {
    const b = menu.querySelector('button').cloneNode(false);
    b.removeAttribute('onclick'); b.removeAttribute('id'); b.classList.remove('btn-save');
    b.dataset.cloud = '1'; b.textContent = testo;
    b.onclick = () => fn().catch(errore);
    menu.append(b);
  });
  const id = new URLSearchParams(location.hash.slice(1)).get('f');
  if (id) apriLink(id).catch(errore);
}, 300));
window.addEventListener('hashchange', () => location.reload());
})();
