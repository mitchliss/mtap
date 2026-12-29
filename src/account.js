// MTap accounts - PASSWORDLESS email-link sign-in with cross-device sync.
// No passwords exist anywhere in this system: you type your email, Firebase
// emails you a one-tap sign-in link, done. Entirely gated on FIREBASE_CONFIG
// (src/firebase-config.js): when it's null, none of this loads and the game
// stays 100% serverless. When configured, the Firebase SDK is loaded on demand
// from Google's CDN and each user's game data (profiles, results, family
// places, crew, history) syncs to their own private Firestore document,
// merged both ways so no device ever loses data.
//
// Where emails live: only inside Firebase Authentication (Google infrastructure,
// encrypted in transit and at rest). We never write emails to Firestore, the
// repo, or share links; the one temporary localStorage copy (needed to complete
// the link on return) is deleted the moment sign-in finishes.

import { combineDays } from './history.js';
import { FIREBASE_CONFIG } from './firebase-config.js';
import { profileKey, playerName, claimHistory, loadJSON, saveJSON } from './game.js';

export const accountsEnabled = !!FIREBASE_CONFIG;

const SDK_VERSION = '10.12.2';
let app = null;
let auth = null;
let db = null;
let authMod = null;
let fsMod = null;
const authListeners = [];

async function ensureFirebase() {
  if (!accountsEnabled) return false;
  if (app) return true;
  const base = `https://www.gstatic.com/firebasejs/${SDK_VERSION}`;
  const [appM, authM, fsM] = await Promise.all([
    import(/* @vite-ignore */ `${base}/firebase-app.js`),
    import(/* @vite-ignore */ `${base}/firebase-auth.js`),
    import(/* @vite-ignore */ `${base}/firebase-firestore.js`),
  ]);
  authMod = authM;
  fsMod = fsM;
  app = appM.initializeApp(FIREBASE_CONFIG);
  auth = authM.getAuth(app);
  db = fsM.getFirestore(app);
  authM.onAuthStateChanged(auth, (user) => {
    for (const cb of authListeners) cb(user);
  });
  return true;
}

export function onAuthChange(cb) {
  authListeners.push(cb);
  // The SDK's first callback waits for the persisted login to be restored.
  if (auth) auth.authStateReady().then(() => cb(auth.currentUser));
  else ensureFirebase().catch(() => cb(null));
}

function friendlyAuthError(e) {
  const code = (e && e.code) || '';
  if (code.includes('invalid-email')) return 'That email doesn\'t look right.';
  if (code.includes('invalid-action-code') || code.includes('expired-action-code')) {
    return 'That sign-in link expired or was already used — send a fresh one.';
  }
  if (code.includes('too-many-requests')) return 'Too many tries — wait a minute and try again.';
  if (code.includes('network')) return 'Network problem — are you online?';
  return 'Something went wrong: ' + (e && e.message ? e.message : 'unknown error');
}

// The email is remembered only until the link is tapped, then deleted.
const PENDING_EMAIL_KEY = 'marctap.account.pendingEmail';

export async function sendLoginLink(email) {
  await ensureFirebase();
  try {
    await authMod.sendSignInLinkToEmail(auth, email, {
      url: window.location.origin + window.location.pathname,
      handleCodeInApp: true,
    });
    try { localStorage.setItem(PENDING_EMAIL_KEY, email); } catch { /* private mode */ }
    return { ok: true };
  } catch (e) { return { ok: false, error: friendlyAuthError(e) }; }
}

// Called on boot: if the page was opened from a sign-in link, finish the login.
export async function completeLoginLink() {
  if (!accountsEnabled) return { ok: false, silent: true };
  if (!window.location.href.includes('oobCode=')) return { ok: false, silent: true };
  const ok = await ensureFirebase();
  if (!ok || !authMod.isSignInWithEmailLink(auth, window.location.href)) {
    return { ok: false, silent: true };
  }
  let email = null;
  try { email = localStorage.getItem(PENDING_EMAIL_KEY); } catch { /* ok */ }
  if (!email) {
    // Link opened on a different device/browser than the one that requested it.
    email = window.prompt('Confirm your email to finish signing in:');
    if (!email) return { ok: false, error: 'Sign-in cancelled.' };
  }
  try {
    await authMod.signInWithEmailLink(auth, email.trim(), window.location.href);
    try { localStorage.removeItem(PENDING_EMAIL_KEY); } catch { /* ok */ }
    // Scrub the one-time code from the URL/history.
    try { history.replaceState(null, '', window.location.origin + window.location.pathname); } catch { /* ok */ }
    return { ok: true };
  } catch (e) { return { ok: false, error: friendlyAuthError(e) }; }
}

export async function signOutUser() {
  await ensureFirebase();
  await authMod.signOut(auth);
}

// ---------- shared photo places ----------
// A photo place uploads once to sharedPlaces/{randomId} (creator must be signed
// in; the compressed photo is a small dataURL). Anyone with the id - it travels
// in the share link - can read it. Docs are immutable once written.

export async function createSharedPlace(data) {
  const ok = await ensureFirebase();
  if (!ok) return { ok: false, error: 'Accounts not configured.' };
  if (!auth.currentUser) return { ok: false, error: 'Sign in (Settings) to share photo challenges.' };
  try {
    const ref = await fsMod.addDoc(fsMod.collection(db, 'sharedPlaces'), {
      name: data.name, hint: data.hint || '', fact: data.fact || '',
      by: data.by || '', lat: data.lat, lng: data.lng,
      photo: data.photo || '', date: data.date || '',
      created: Date.now(),
    });
    return { ok: true, id: ref.id };
  } catch (e) {
    return { ok: false, error: 'Photo upload failed: ' + (e && e.message ? e.message : 'unknown') };
  }
}

export async function fetchSharedPlace(id) {
  const ok = await ensureFirebase();
  if (!ok) return null;
  try {
    const snap = await fsMod.getDoc(fsMod.doc(db, 'sharedPlaces', id));
    return snap.exists() ? snap.data() : null;
  } catch {
    return null;
  }
}

export function currentUser() { return auth ? auth.currentUser : null; }

// ---------- two-way merge sync ----------

// Remote wins only where it's strictly better (higher score) or missing locally;
// local always survives. Then the merged state is written back up.
export function mergeRemoteIntoLocal(remote) {
  if (!remote) return;

  const players = loadJSON('social.players', {});
  for (const [key, rp] of Object.entries(remote.players || {})) {
    const lp = players[key] || { name: rp.name, results: {}, isLocal: false };
    for (const [pn, rr] of Object.entries(rp.results || {})) {
      if (!lp.results[pn] || (rr && rr.t > lp.results[pn].t)) lp.results[pn] = rr;
    }
    lp.isLocal = lp.isLocal || !!rp.isLocal;
    players[key] = lp;
  }
  saveJSON('social.players', players);

  const places = loadJSON('social.places', []);
  for (const rp of remote.places || []) {
    if (rp && rp.name && !places.some((p) => p.name.toLowerCase() === rp.name.toLowerCase())) {
      places.push(rp);
    }
  }
  saveJSON('social.places', places);

  const crew = loadJSON('social.crew', { name: '', members: [] });
  const rc = remote.crew || {};
  if (!crew.name && rc.name) crew.name = rc.name;
  for (const m of rc.members || []) {
    if (m && !crew.members.some((x) => x.toLowerCase() === m.toLowerCase())) crew.members.push(m);
  }
  saveJSON('social.crew', crew);

  const remoteOwner = (playerName(remote.historyOwner) || playerName(remote.active)).toLowerCase();
  const localOwner = claimHistory();
  if (!localOwner && remoteOwner) saveJSON('historyOwner', remoteOwner);
  if (!loadJSON('social.active', null) && remote.active) saveJSON('social.active', remote.active);
  const primary = claimHistory();
  const history = loadJSON('history', {});
  saveJSON('history', combineDays(history, primary, remote.history, remoteOwner));
}

export async function syncNow() {
  const ok = await ensureFirebase();
  if (!ok) return { ok: false, error: 'Accounts not configured.' };
  if (!auth.currentUser) return { ok: false, error: 'Not signed in.' };
  try {
    const uid = auth.currentUser.uid;
    const ref = fsMod.doc(db, 'users', uid);
    const selected = profileKey();
    const remote = await fsMod.runTransaction(db, async transaction => {
      const snap = await transaction.get(ref);
      const prior = snap.exists() ? snap.data() : {};
      if (auth.currentUser?.uid !== uid || profileKey() !== selected) throw Error('Player changed. Sync again.');
      // Only publish the selected profile. Keep other profiles already in
      // this account intact, even if another device saved during the sync.
      const owner = (playerName(prior.historyOwner) || playerName(prior.active)).toLowerCase();
      if (selected && owner && selected !== owner && !prior.players?.[selected]?.isLocal)
        throw Error('This account belongs to another player. Switch player or sign in with your own email.');
      if (selected && !owner && Object.keys(prior.history || {}).some(k => /^\d+$/.test(k)))
        throw Error('Older games have no player name. They were left untouched.');
      const primary = owner || selected;
      const places = [...(prior.places || [])];
      for (const { photo, ...place } of loadJSON('social.places', [])) {
        if (!places.some(p => p.name?.toLowerCase() === place.name?.toLowerCase())) places.push(place);
      }
      const crew = loadJSON('social.crew', { name: '', members: [] });
      const players = { ...prior.players };
      const local = loadJSON('social.players', {})[selected];
      if (selected && local?.isLocal) {
        players[selected] = { ...local, results: { ...local.results, ...players[selected]?.results } };
      }
      if (selected) transaction.set(ref, {
        ...prior, players, places,
        crew: { name: crew.name || prior.crew?.name || '',
          members: [...new Set([...(prior.crew?.members || []), ...(crew.members || [])])] },
        history: combineDays(prior.history || {}, primary, loadJSON('history', {}), claimHistory(), selected),
        historyOwner: primary, active: loadJSON('social.active', null), updated: Date.now(),
      });
      return prior;
    });
    if (auth.currentUser?.uid !== uid || profileKey() !== selected) throw Error('Player changed. Sync again.');
    mergeRemoteIntoLocal(remote);
    saveJSON('account.lastSync', Date.now());
    return { ok: true };
  } catch (e) {
    return { ok: false, error: 'Sync failed: ' + (e && e.message ? e.message : 'unknown') };
  }
}

export function lastSyncTime() { return loadJSON('account.lastSync', null); }
