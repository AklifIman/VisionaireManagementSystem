const functions = require('firebase-functions');
const admin = require('firebase-admin');
const express = require('express');
const cors = require('cors');

admin.initializeApp();
const db = admin.firestore();

const app = express();
app.use(cors({ origin: true }));
app.use(express.json());

// verify token + attach user
async function verifyToken(req, res, next) {
  const h = req.headers.authorization || '';
  if (!h.startsWith('Bearer ')) return res.status(401).send('Missing token');
  const idToken = h.split('Bearer ')[1];
  try {
    const decoded = await admin.auth().verifyIdToken(idToken);
    req.user = decoded;
    return next();
  } catch (e) {
    console.error('verifyToken error', e);
    return res.status(401).send('Invalid token');
  }
}

function adminOnly(req, res, next) {
  if (req.user && req.user.role === 'admin') return next();
  return res.status(403).send('Admin only');
}

function adminOrCoach(req, res, next) {
  if (req.user && (req.user.role === 'admin' || req.user.role === 'coach')) return next();
  return res.status(403).send('Admin or Coach only');
}

// ---------- Players CRUD (admin) ----------
app.post('/players', verifyToken, adminOnly, async (req, res) => {
  try {
    const payload = req.body;
    payload.createdAt = admin.firestore.FieldValue.serverTimestamp();
    const ref = await db.collection('players').add(payload);
    res.json({ id: ref.id });
  } catch (err) {
    console.error(err);
    res.status(500).send('Error creating player');
  }
});

app.get('/players', verifyToken, async (req, res) => {
  try {
    const snaps = await db.collection('players').get();
    const list = snaps.docs.map(d => ({ id: d.id, ...d.data() }));
    res.json(list);
  } catch (err) {
    console.error(err);
    res.status(500).send('Error fetching players');
  }
});

app.put('/players/:id', verifyToken, adminOnly, async (req, res) => {
  try {
    await db.collection('players').doc(req.params.id).set(req.body, { merge: true });
    res.send('Updated');
  } catch (err) {
    console.error(err);
    res.status(500).send('Error updating player');
  }
});

app.delete('/players/:id', verifyToken, adminOnly, async (req, res) => {
  try {
    await db.collection('players').doc(req.params.id).delete();
    res.send('Deleted');
  } catch (err) {
    console.error(err);
    res.status(500).send('Error deleting');
  }
});

// ---------- Schedules CRUD (admin) ----------
app.post('/schedules', verifyToken, adminOnly, async (req, res) => {
  try {
    const payload = req.body;
    payload.createdAt = admin.firestore.FieldValue.serverTimestamp();
    const ref = await db.collection('schedules').add(payload);
    res.json({ id: ref.id });
  } catch (err) {
    console.error(err);
    res.status(500).send('Error creating schedule');
  }
});

app.get('/schedules', verifyToken, async (req, res) => {
  try {
    const snaps = await db.collection('schedules').orderBy('date').get();
    res.json(snaps.docs.map(d => ({ id: d.id, ...d.data() })));
  } catch (err) {
    console.error(err);
    res.status(500).send('Error fetching schedules');
  }
});

app.delete('/schedules/:id', verifyToken, adminOnly, async (req, res) => {
  try {
    await db.collection('schedules').doc(req.params.id).delete();
    res.send('Deleted');
  } catch (err) {
    console.error(err);
    res.status(500).send('Error deleting schedule');
  }
});

// ---------- AI generate recommendation (admin or coach) ----------
app.post('/ai/generate', verifyToken, adminOrCoach, async (req, res) => {
  try {
    const { playerId } = req.body;
    if (!playerId) return res.status(400).send('playerId required');
    const playerSnap = await db.collection('players').doc(playerId).get();
    if (!playerSnap.exists) return res.status(404).send('Player not found');
    const player = playerSnap.data();

    const prompt = `Create a 3-step, 2-week personalized training plan for this player. Include drills, sets, reps, and recovery. Player data: ${JSON.stringify(player)}`;

    // call OpenAI (key stored in functions config)
    const key = functions.config().openai.key;
    if (!key) return res.status(500).send('OpenAI key not configured');

    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${key}`
      },
      body: JSON.stringify({
        model: 'gpt-4o-mini',
        messages: [{ role: 'user', content: prompt }],
        max_tokens: 700
      })
    });
    const data = await response.json();
    const aiText = data?.choices?.[0]?.message?.content ?? 'No response';

    const rec = {
      playerId,
      playerUserId: player.playerUserId || null,
      prompt,
      response: aiText,
      createdBy: req.user.uid,
      createdAt: admin.firestore.FieldValue.serverTimestamp()
    };
    const rref = await db.collection('ai_recommendations').add(rec);
    res.json({ id: rref.id, recommendation: aiText });
  } catch (err) {
    console.error(err);
    res.status(500).send('Error generating AI recommendation');
  }
});

// Export functions API
exports.api = functions.https.onRequest(app);
