const admin = require('firebase-admin');
const serviceAccount = require('./serviceAccountKey.json'); // download from Firebase console

admin.initializeApp({ credential: admin.credential.cert(serviceAccount) });

const uid = process.argv[2];
const role = process.argv[3]; // 'admin' | 'coach' | 'player'
if (!uid || !role) { console.log('Usage: node setCustomClaim.js <uid> <role>'); process.exit(1); }

admin.auth().setCustomUserClaims(uid, { role })
  .then(() => {
    console.log(`Set role=${role} for user ${uid}`);
    process.exit(0);
  })
  .catch(err => { console.error(err); process.exit(1); });
