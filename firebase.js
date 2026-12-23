import { firebaseConfig } from './firebase-config.js';

// Every visitor shares this journal. Firestore rules must explicitly allow it.
export const GLOBAL_USER = 'global';
export const configured = Boolean(firebaseConfig?.apiKey && firebaseConfig?.projectId && firebaseConfig?.appId);
let services;

export async function connect() {
  if (!configured) throw new Error('Add your Firebase configuration to firebase-config.js first.');
  if (!services) services = initialize().catch(error => { services = null; throw error; });
  return services;
}

async function initialize() {
  const base = 'https://www.gstatic.com/firebasejs/13.5.1/';
  const [app, db] = await Promise.all([
    import(base + 'firebase-app.js'),
    import(base + 'firebase-firestore.js')
  ]);
  const instance = app.initializeApp(firebaseConfig);
  return { db, database: db.getFirestore(instance) };
}

export function watchCollection(s, name, callback, onError) {
  return s.db.onSnapshot(s.db.collection(s.database, 'users', GLOBAL_USER, name), snapshot => {
    callback(snapshot.docs.map(doc => ({ ...doc.data(), id: doc.id })));
  }, onError);
}
export function saveDocument(s, name, id, data) {
  const ref = id ? s.db.doc(s.database, 'users', GLOBAL_USER, name, id) : s.db.doc(s.db.collection(s.database, 'users', GLOBAL_USER, name));
  return s.db.setDoc(ref, { ...data, updatedAt: s.db.serverTimestamp(), ...(!id ? { createdAt: s.db.serverTimestamp() } : {}) }, { merge: true });
}
export function deleteDocument(s, name, id) {
  return s.db.deleteDoc(s.db.doc(s.database, 'users', GLOBAL_USER, name, id));
}

const contentKeys = ['title','date','category','concept','explanation','example','observation','takeaway','tags','bookmark','pinned','sources'];
function contentOf(data) {
  return Object.fromEntries(contentKeys.filter(key => data[key] !== undefined).map(key => [key,data[key]]));
}
function globalCollection(s, name) { return s.db.collection(s.database, 'users', GLOBAL_USER, name); }
function learningRef(s, id) { return s.db.doc(s.database, 'users', GLOBAL_USER, 'learnings', id); }

// Archive the previous server copy in the same transaction as each content edit.
export async function saveLearning(s, id, data) {
  if (!id) return saveDocument(s, 'learnings', null, data);
  const ref = learningRef(s,id), version = s.db.doc(globalCollection(s,'versions'));
  return s.db.runTransaction(s.database, async transaction => {
    const old = await transaction.get(ref);
    if (!old.exists() || old.data().deletedAt) throw new Error('This learning is no longer active.');
    transaction.set(version, { entryId:id, snapshot:contentOf(old.data()), savedAt:s.db.serverTimestamp() });
    transaction.update(ref, { ...data, updatedAt:s.db.serverTimestamp() });
  });
}
export function moveToTrash(s,id) {
  return s.db.updateDoc(learningRef(s,id), { deletedAt:s.db.serverTimestamp(), updatedAt:s.db.serverTimestamp() });
}
export function restoreLearning(s,id) {
  return s.db.updateDoc(learningRef(s,id), { deletedAt:s.db.deleteField(), updatedAt:s.db.serverTimestamp() });
}
export async function getVersions(s,id) {
  const query = s.db.query(globalCollection(s,'versions'), s.db.where('entryId','==',id));
  const result = await s.db.getDocs(query);
  return result.docs.map(doc => ({ ...doc.data(), id:doc.id })).sort((a,b) => (b.savedAt?.seconds || 0) - (a.savedAt?.seconds || 0));
}
export async function purgeLearning(s,id) {
  const versions = await getVersions(s,id);
  // Firestore batches have a 500-operation limit.
  for (let i = 0; i < versions.length; i += 400) {
    const batch = s.db.writeBatch(s.database);
    versions.slice(i,i+400).forEach(v => batch.delete(s.db.doc(s.database,'users',GLOBAL_USER,'versions',v.id)));
    await batch.commit();
  }
  return s.db.deleteDoc(learningRef(s,id));
}
