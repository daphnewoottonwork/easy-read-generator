// server/index.js
require('dotenv').config();
const express = require('express');
const session = require('express-session');
const fetch = require('node-fetch');
const path = require('path');
const fs = require('fs');
const { Document, Packer, Paragraph, TextRun } = require('docx');

const app = express();
const PORT = process.env.PORT || 3000;

if (!process.env.ANTHROPIC_API_KEY) {
  console.warn('Warning: ANTHROPIC_API_KEY not set. The service will fail to call Anthropic until set.');
}

app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(session({ secret: process.env.SESSION_SECRET || 'dev-secret', resave: false, saveUninitialized: true }));

// Serve static frontend (the updated HTML lives at repo root when deployed together)
app.use(express.static(path.join(__dirname, '..')));

// Simple allowlist check helper
function isAllowed(username) {
  const allowlist = (process.env.ALLOWLIST || '').split(',').map(s => s.trim()).filter(Boolean);
  if (allowlist.length === 0) return false;
  return allowlist.includes(username);
}

// GitHub OAuth endpoints
app.get('/auth/github', (req, res) => {
  const clientId = process.env.GITHUB_CLIENT_ID;
  const redirect = (process.env.GITHUB_OAUTH_CALLBACK || (req.protocol + '://' + req.get('host') + '/auth/callback'));
  if (!clientId) return res.status(500).send('GITHUB_CLIENT_ID not configured');
  const state = Math.random().toString(36).slice(2);
  req.session.oauth_state = state;
  const url = `https://github.com/login/oauth/authorize?client_id=${clientId}&redirect_uri=${encodeURIComponent(redirect)}&scope=read:user`;
  res.redirect(url);
});

app.get('/auth/callback', async (req, res) => {
  try {
    const { code, state } = req.query;
    if (!code || !state || state !== req.session.oauth_state) return res.status(400).send('Invalid OAuth state');
    const tokenResp = await fetch('https://github.com/login/oauth/access_token', {
      method: 'POST',
      headers: { 'Accept': 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ client_id: process.env.GITHUB_CLIENT_ID, client_secret: process.env.GITHUB_CLIENT_SECRET, code })
    });
    const tokenJson = await tokenResp.json();
    if (!tokenJson.access_token) return res.status(400).send('No access token');
    const userResp = await fetch('https://api.github.com/user', {
      headers: { Authorization: 'token ' + tokenJson.access_token, 'User-Agent': 'easy-read-generator' }
    });
    const userJson = await userResp.json();
    const username = userJson.login;
    if (!isAllowed(username)) return res.status(403).send('User not in allowlist');
    // Mark session as authenticated
    req.session.user = { login: username };
    res.redirect('/easy_read_generator_v4.html');
  } catch (e) {
    console.error(e);
    res.status(500).send('OAuth callback error: ' + e.message);
  }
});

app.get('/auth/status', (req, res) => {
  if (req.session && req.session.user) return res.json({ ok: true, user: req.session.user });
  return res.json({ ok: false });
});

// Generate endpoint; expects `state` object in body
app.post('/api/generate', async (req, res) => {
  try {
    if (!req.session || !req.session.user) return res.status(401).json({ error: 'Not authenticated' });
    const username = req.session.user.login;
    if (!isAllowed(username)) return res.status(403).json({ error: 'User not allowed' });

    const state = req.body.state;
    if (!state || !state.topic || !state.keyMessages) return res.status(400).json({ error: 'Missing required fields in state' });

    // Recreate the prompt (simplified) — mirror the client prompt logic
    const typeInstr = {
      easy_read: 'Write as an Easy Read. Use second person "you" or third person. Informational, clear, accessible.',
      social_story: 'Write as a first-person social story using "I" statements throughout. Follow social story standards: use mostly descriptive sentences.',
      narrative: `Begin with a short story about a fictional character${state.personName ? ' named ' + state.personName : ''} facing this situation (2-3 sections). Use warm storytelling in short sentences.`,
      hybrid: 'Begin with third-person or second-person "you" information sections. Transition to first-person "I" guidance sections for the practical parts.'
    }[state.docType] || 'Write as an Easy Read.';

    const wordListInstr = state.complexTerms ? `The document must use these terms: ${state.complexTerms}. Include them in the word_list array with plain-language definitions. Bold the term on its FIRST appearance in content using **term**.` : 'Only include a word_list if the content genuinely requires a term that cannot be replaced with a simpler word.';

    const prompt = `You are an expert in Easy Read, social stories, and accessible communication for people with intellectual disability. Follow Australian best-practice standards.

${typeInstr}

TOPIC: ${state.topic}
PURPOSE: ${state.purpose || 'Inform and support the person'}
CONTEXT: ${state.context || 'General disability support setting, Endeavour Foundation'}
AUDIENCE: ${ (state.audience || []).join(', ') || 'Adults with intellectual disability' }
TONE: ${(state.tones || []).join(', ') || 'Warm and clear'}
KEY MESSAGES (all must be addressed):
${state.keyMessages}
SECTIONS TO INCLUDE: ${(state.sections || []).join(', ')}
${state.avoid ? 'HANDLE SENSITIVELY: ' + state.avoid : ''}
${state.personName && state.docType !== 'narrative' ? `The person's name is ${state.personName}. Use their name in first-person sections.` : ''}

STRICT WRITING RULES:
1. One idea per sentence only.
2. Aim for 8 words. Hard maximum 12 words per sentence.
3. Use the simplest possible word. Replace any technical word with an everyday one unless it must be defined.
4. Active voice only. Never passive.
5. Positive framing — say what IS or WILL happen.
6. Section headings: plain noun phrase, 4 words maximum.
7. Bold a complex term on its FIRST use only, using **term** syntax.
8. Include emotional validation sentences — short sentences that name and normalise feelings — wherever emotionally relevant. These go in their own block with type "validation".
9. Group 1–3 closely related sentences into a single block sharing one image. Do not put every sentence in its own block.
10. Output document content only. No meta-commentary.

${wordListInstr}

OUTPUT: valid JSON only. No markdown. No explanation.

{
  "title": "plain document title",
  "intro_sentence": "one welcoming sentence saying what this document is about",
  "sections": [
    {
      "heading": "section heading max 4 words",
      "blocks": [
        {"type":"content","emoji":"🏥","sentences":["sentence one.","sentence two."]},
        {"type":"validation","emoji":"💙","sentences":["This can feel very hard.","All feelings are okay."]}
      ]
    }
  ],
  "word_list": [
    {"term":"euthanasia","definition":"means a vet helps a pet die peacefully so it does not suffer."}
  ],
  "closing_sentence": "one warm affirming closing sentence",
  "footer_org": "Endeavour Foundation"
}
`;

    // Call Anthropic — use v1/messages as in original client code. Adjust if your key/model needs a different endpoint.
    const anthropicResp = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-API-Key': process.env.ANTHROPIC_API_KEY, 'Accept': 'application/json' },
      body: JSON.stringify({ model: process.env.ANTHROPIC_MODEL || 'claude-sonnet-4-6', max_tokens: 1200, messages: [{ role: 'user', content: prompt }] })
    });
    if (!anthropicResp.ok) {
      const txt = await anthropicResp.text();
      console.error('Anthropic error', anthropicResp.status, txt);
      return res.status(502).json({ error: 'Anthropic API error', detail: txt });
    }
    const anthData = await anthropicResp.json();
    // anthData shape may vary — try to extract text
    let raw = '';
    if (Array.isArray(anthData.content)) raw = anthData.content.map(b => b.text || '').join('');
    else raw = anthData?.content || anthData?.result || JSON.stringify(anthData);
    const clean = String(raw).replace(/```json|```/g, '').trim();
    let doc;
    try { doc = JSON.parse(clean); } catch (e) {
      console.error('Failed to parse LLM JSON', e.message, clean.slice(0,200));
      return res.status(502).json({ error: 'Failed to parse LLM response as JSON', detail: clean.slice(0,200) });
    }

    // Build .docx using docx library
    const docx = new Document();
    const children = [];
    children.push(new Paragraph({ text: doc.title || 'Easy Read', heading: 'Heading1' }));
    if (doc.intro_sentence) children.push(new Paragraph({ text: doc.intro_sentence }));

    (doc.sections || []).forEach(section => {
      if (section.heading) children.push(new Paragraph({ text: section.heading, heading: 'Heading2' }));
      (section.blocks || []).forEach(block => {
        (block.sentences || []).forEach(s => children.push(new Paragraph({ children: [ new TextRun(s) ] })));
      });
    });

    if (doc.closing_sentence) children.push(new Paragraph({ text: doc.closing_sentence }));

    docx.addSection({ children });

    const buffer = await Packer.toBuffer(docx);

    const filename = `easy_read_${Date.now()}.docx`;
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    return res.send(buffer);

  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: e.message });
  }
});

app.listen(PORT, () => {
  console.log(`Server listening on port ${PORT}`);
});
