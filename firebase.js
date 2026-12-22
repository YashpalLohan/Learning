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
