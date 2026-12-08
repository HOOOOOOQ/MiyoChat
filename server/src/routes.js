import { Router } from 'express';
import { User, Device, Conversation, Message } from './models.js';
import { verifyGoogleIdToken, signAccessToken, requireAuth } from './auth.js';
import { createPairing, approvePairing, pairingStatus } from './pairing.js';

export const router = Router();

router.get('/health', (_req, res) => res.json({ ok: true, service: 'miyochat-api' }));

router.post('/auth/google', async (req, res) => {
  try {
    const profile = await verifyGoogleIdToken(req.body.idToken);
    let user = await User.findOne({ googleSub: profile.googleSub });
    if (!user) user = await User.create(profile);
    else {
      user.email = profile.email; user.displayName = profile.displayName; user.photoUrl = profile.photoUrl;
      await user.save();
    }
    return res.json({ accessToken: signAccessToken(user), user: publicUser(user), needsUsername: !user.usernameSet });
  } catch (e) {
    return res.status(401).json({ error: e.message || 'Google sign-in failed' });
  }
});

router.post('/auth/username', requireAuth, async (req, res) => {
  const username = String(req.body.username || '').trim().toLowerCase();
  if (!/^[a-z0-9_]{3,20}$/.test(username)) return res.status(400).json({ error: 'Username must be 3–20 characters: a-z, 0-9, underscore' });
  try {
    req.user.username = username; req.user.usernameSet = true; await req.user.save();
    return res.json({ user: publicUser(req.user) });
  } catch {
    return res.status(409).json({ error: 'Username is already taken' });
  }
});

router.get('/me', requireAuth, (req, res) => res.json({ user: publicUser(req.user) }));

router.post('/devices/pairing', async (_req, res) => {
  const data = await createPairing();
  res.json(data);
});
router.get('/devices/pairing/:token', async (req, res) => res.json(await pairingStatus(req.params.token)));
router.post('/devices/pairing/approve', requireAuth, async (req, res) => {
  try {
    await approvePairing(String(req.body.token || ''), req.user, String(req.body.label || 'MiyoChat Web'));
    res.json({ ok: true });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

router.get('/devices', requireAuth, async (req, res) => {
  const devices = await Device.find({ userId: req.user._id, revokedAt: null }).select('-__v');
  res.json({ devices });
});
router.delete('/devices/:id', requireAuth, async (req, res) => {
  const device = await Device.findOneAndUpdate(
    { _id: req.params.id, userId: req.user._id, revokedAt: null },
    { revokedAt: new Date() }, { new: true }
  );
  if (!device) return res.status(404).json({ error: 'Device not found' });
  res.json({ ok: true });
});

router.post('/conversations/direct', requireAuth, async (req, res) => {
  const username = String(req.body.username || '').toLowerCase();
  const other = await User.findOne({ username, usernameSet: true });
  if (!other) return res.status(404).json({ error: 'User not found' });
  if (String(other._id) === String(req.user._id)) return res.status(400).json({ error: 'Cannot start chat with yourself' });
  const participants = [req.user._id, other._id].sort((a,b) => String(a).localeCompare(String(b)));
  let conversation = await Conversation.findOne({ type: 'direct', participants: { $all: participants, $size: 2 } });
  if (!conversation) conversation = await Conversation.create({ type: 'direct', participants });
  res.json({ conversation });
});

router.get('/conversations', requireAuth, async (req, res) => {
  const conversations = await Conversation.find({ participants: req.user._id }).sort({ lastMessageAt: -1 }).limit(100);
  res.json({ conversations });
});
router.get('/conversations/:id/messages', requireAuth, async (req, res) => {
  const conversation = await Conversation.findOne({ _id: req.params.id, participants: req.user._id });
  if (!conversation) return res.status(404).json({ error: 'Conversation not found' });
  const messages = await Message.find({ conversationId: conversation._id }).sort({ createdAt: -1 }).limit(50);
  res.json({ messages: messages.reverse() });
});

function publicUser(user) {
  return { id: String(user._id), username: user.username, usernameSet: user.usernameSet,
    displayName: user.displayName, email: user.email, photoUrl: user.photoUrl };
}
