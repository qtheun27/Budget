// Fonctions serveur — Bud Jet (Firebase, région europe-west1, comme la base)
//
// rappelsDuMatin : chaque jour à 8 h (heure de Bruxelles), rappels d'échéance groupés par compte.
// messageSupport : à chaque message du centre d'aide, notification immédiate
//                  - message d'un utilisateur → l'administrateur
//                  - réponse de l'administrateur → l'utilisateur concerné
// La clé VAPID privée reste dans Firestore (server/vapid), jamais dans le code.
// askJet         : question posée à Jet (IA). La clé d'API est un secret (Secret Manager), jamais dans le code.

import { initializeApp } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { setGlobalOptions, logger } from 'firebase-functions/v2';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { defineSecret } from 'firebase-functions/params';
import webpush from 'web-push';
import { runReminders, setupPush, pushToUser, APP_URL } from './lib/notify.mjs';
import { askJet as runJet, Anthropic, DAILY_LIMIT, MODEL as JET_MODEL, MODELS as JET_MODELS } from './lib/jet.mjs';

initializeApp();
const db = getFirestore();
setGlobalOptions({ region: 'europe-west1', maxInstances: 2, memory: '256MiB' });

// Compte administrateur (q.theuninck@gmail.com) : identifiant public, pas un secret.
// Le connaître évite de donner aux fonctions un accès à la liste des comptes.
const ADMIN_UID = '67zWQidP9gaAoOT8FD3GHiLigRT2';
const TOPICS = { question: 'Question', bug: 'Bug', idea: 'Idée' };
const log = (...a) => logger.info(a.join(' '));

export const rappelsDuMatin = onSchedule({ schedule: '0 8 * * *', timeZone: 'Europe/Brussels', retryCount: 2, timeoutSeconds: 300 },
  () => runReminders({ db, webpush, FieldValue, log }));

export const messageSupport = onDocumentCreated({ document: 'support/{uid}/messages/{mid}', timeoutSeconds: 60 }, async event => {
  const m = event.data && event.data.data(); if (!m) return;
  const uid = event.params.uid;
  const thread = (await db.doc(`support/${uid}`).get()).data() || {};
  await setupPush(db, webpush);
  const text = String(m.text || '').replace(/\s+/g, ' ').slice(0, 180);
  if (m.from === 'user') {
    if (ADMIN_UID === uid) return;   // l'administrateur s'écrit à lui-même : rien à notifier
    const who = thread.name || thread.email || 'Un utilisateur';
    log(`Message de ${uid.slice(0, 6)}… → administrateur`);
    await pushToUser({ db, webpush, uid: ADMIN_UID, log, payload: {
      title: `${who} · ${TOPICS[thread.topic] || 'Message'}`, body: text, url: `${APP_URL}#support/${uid}`, tag: `support-${uid}` } });
  } else if (m.from === 'admin') {
    log(`Réponse → ${uid.slice(0, 6)}…`);
    await pushToUser({ db, webpush, uid, log, payload: {
      title: 'Réponse du centre d\'aide', body: text, url: `${APP_URL}#aide`, tag: 'support-reponse' } });
  }
});

// ---------- Jet : questions libres (IA) ----------
// Modèle choisi par l'administrateur (console) : relu au plus une fois par minute.
let modelCache = { at: 0, v: JET_MODEL };
async function jetModel(){
  if(Date.now() - modelCache.at < 60000) return modelCache.v;
  try { const m = (await db.doc('config/app').get()).data()?.aiModel; modelCache = { at: Date.now(), v: JET_MODELS.includes(m) ? m : JET_MODEL }; }
  catch { modelCache.at = Date.now(); }
  return modelCache.v;
}
const ANTHROPIC_API_KEY = defineSecret('ANTHROPIC_API_KEY');
const GLOBAL_DAILY_LIMIT = 150;   // questions par jour pour toute l'appli (≈ 3 € maximum)
export const askJet = onCall({ secrets: [ANTHROPIC_API_KEY], timeoutSeconds: 90, memory: '256MiB', maxInstances: 3 }, async req => {
  const uid = req.auth?.uid; if(!uid) throw new HttpsError('unauthenticated', 'Connecte-toi pour parler à Jet.');
  const { question, context, history } = req.data || {};
  if(typeof question !== 'string' || !question.trim()) throw new HttpsError('invalid-argument', 'Question vide.');
  // Limite quotidienne par personne (compteur côté serveur, illisible pour l'appli)
  const day = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Brussels' });
  // + plafond global de l'appli (tous comptes confondus) : protège la facture même si quelqu'un crée des comptes en série.
  const ref = db.doc(`aiUsage/${uid}`), gref = db.doc('aiUsage/_global');
  const n = await db.runTransaction(async t => {
    const d = (await t.get(ref)).data() || {}, g = (await t.get(gref)).data() || {};
    const c = d.day === day ? (d.n || 0) : 0, gc = g.day === day ? (g.n || 0) : 0;
    if(gc >= GLOBAL_DAILY_LIMIT) return -2; if(c >= DAILY_LIMIT) return -1;
    t.set(ref, { day, n: c + 1, at: Date.now() }); t.set(gref, { day, n: gc + 1 }); return c + 1; });
  if(n === -2) throw new HttpsError('resource-exhausted', "Jet a beaucoup travaillé aujourd'hui. Reviens demain !");
  if(n < 0) throw new HttpsError('resource-exhausted', `Tu as posé ${DAILY_LIMIT} questions aujourd'hui. Jet se repose, reviens demain !`);
  try {
    const model = await jetModel();
    const r = await runJet({ apiKey: ANTHROPIC_API_KEY.value(), question: question.trim(), context, history: Array.isArray(history) ? history : [], model });
    if(r.usage) log('askJet', uid.slice(0, 6), model, `in=${r.usage.input_tokens} cache=${r.usage.cache_read_input_tokens || 0} out=${r.usage.output_tokens}`);
    return { text: r.text, left: DAILY_LIMIT - n };
  } catch(e){
    if(e instanceof Anthropic.AuthenticationError){ logger.error('askJet: clé d\'API refusée'); throw new HttpsError('failed-precondition', 'Jet n\'est pas encore configuré.'); }
    if(e instanceof Anthropic.RateLimitError){ throw new HttpsError('unavailable', 'Jet est très demandé. Réessaie dans une minute.'); }
    if(e instanceof Anthropic.APIError){ logger.error(`askJet: erreur ${e.status}`, e.message); throw new HttpsError('unavailable', 'Jet ne répond pas pour le moment. Réessaie plus tard.'); }
    logger.error('askJet', e); throw new HttpsError('internal', 'Jet ne répond pas pour le moment.');
  }
});
