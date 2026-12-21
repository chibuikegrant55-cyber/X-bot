import makeWASocket, {
  useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion
} from '@whiskeysockets/baileys';
import pino from 'pino';
import qrcode from 'qrcode-terminal';
import fs from 'node:fs';
import path from 'node:path';
import yts from 'yt-search';

const CONFIG = {
  name: process.env.BOT_NAME || 'X-BOT',
  prefix: process.env.PREFIX || 'x',
  owner: (process.env.OWNER_NUMBER || '').replace(/\D/g, ''),
  admins: (process.env.ADMIN_NUMBERS || process.env.OWNER_NUMBER || '')
    .split(',').map(v => v.replace(/\D/g, '')).filter(Boolean),
  mode: process.env.BOT_MODE === 'private' ? 'private' : 'public',
  pairingNumber: (process.env.PAIRING_NUMBER || '').replace(/\D/g, '')
};
if (!CONFIG.owner) CONFIG.owner = CONFIG.admins[0] || '';

const DATA_DIR = './data';
const AUTH_DIR = './session';
const DB_FILE = path.join(DATA_DIR, 'database.json');
fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(AUTH_DIR, { recursive: true });

const defaults = {
  mode: CONFIG.mode, custom: {}, warnings: {}, antilink: [], antibadword: [],
  welcome: [], goodbye: [], badwords: ['scam', 'fraud'], afk: {}
};
let db = { ...defaults };
try {
  if (fs.existsSync(DB_FILE)) db = { ...defaults, ...JSON.parse(fs.readFileSync(DB_FILE, 'utf8')) };
} catch (e) { console.error('Database load error:', e.message); }
function saveDB() {
  const temp = `${DB_FILE}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(db, null, 2));
  fs.renameSync(temp, DB_FILE);
}
const started = Date.now();
const uptime = () => {
  const n = Math.floor((Date.now() - started) / 1000);
  return `${Math.floor(n / 3600)}h ${Math.floor(n % 3600 / 60)}m ${n % 60}s`;
};
const isAdminNumber = n => CONFIG.admins.includes(n);
const jidNumber = jid => (jid || '').split('@')[0].split(':')[0].replace(/\D/g, '');
const pick = a => a[Math.floor(Math.random() * a.length)];
const menus = {
  admin: 'mode public/private, addcmd name | reply, delcmd name, listcmd, broadcast message',
  group: 'antilink on/off, antibadword on/off, warn @user, warnings @user, resetwarn @user, kick @user, promote @user, demote @user, mute, unmute, tagall, welcome on/off, goodbye on/off, rules',
  fun: 'joke, quote, fact, coin, dice, 8ball, rps rock|paper|scissors, choose item1,item2',
  tools: 'calc 12*(4+2), base64 text, reverse text, count text, translate text, weather city, wiki topic, qr text',
  media: 'imagine prompt, play song, ytsearch query, sticker (reply to image)',
  ai: 'ai question'
};
const menuText = () => `╭━━━ *${CONFIG.name} v4.0* ━━━╮
Prefix: ${CONFIG.prefix}
Mode: ${db.mode}
Uptime: ${uptime()}
╰━━━━━━━━━━━━━━━━━━╯

*xmenu admin*
${menus.admin}

*xmenu group*
${menus.group}

*xmenu fun*
${menus.fun}

*xmenu tools*
${menus.tools}

*xmenu media*
${menus.media}

*xmenu ai*
${menus.ai}

Type ${CONFIG.prefix}help for this menu.`;

async function externalText(url, timeoutMs = 25000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { signal: controller.signal, headers: { 'user-agent': 'X-BOT/4.0' } });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response;
  } finally { clearTimeout(timer); }
}
async function ai(prompt) {
  const r = await externalText(`https://text.pollinations.ai/${encodeURIComponent(prompt)}`);
  return (await r.text()).slice(0, 3500);
}
async function imageBuffer(prompt) {
  const r = await externalText(`https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?width=768&height=768&nologo=true`, 60000);
  return Buffer.from(await r.arrayBuffer());
}
function safeCalc(expression) {
  const s = expression.replace(/\s/g, '');
  if (!s || s.length > 100 || !/^[0-9+\-*/().%]+$/.test(s)) throw new Error('Invalid expression');
  // A small arithmetic parser; no eval or Function constructor.
  let i = 0;
  function primary() {
    if (s[i] === '+' || s[i] === '-') {
      const sign = s[i++] === '-' ? -1 : 1;
      return sign * primary();
    }
    if (s[i] === '(') {
      i++; const v = sum();
      if (s[i++] !== ')') throw new Error('Missing )');
      return v;
    }
    const m = s.slice(i).match(/^(?:\d+(?:\.\d*)?|\.\d+)/);
    if (!m) throw new Error('Number expected');
    i += m[0].length; return Number(m[0]);
  }
  function product() {
    let v = primary();
    while (['*', '/', '%'].includes(s[i])) {
      const op = s[i++], b = primary();
      if ((op === '/' || op === '%') && b === 0) throw new Error('Division by zero');
      v = op === '*' ? v * b : op === '/' ? v / b : v % b;
    }
    return v;
  }
  function sum() {
    let v = product();
    while (s[i] === '+' || s[i] === '-') {
      const op = s[i++], b = product();
      v = op === '+' ? v + b : v - b;
    }
    return v;
  }
  const result = sum();
  if (i !== s.length || !Number.isFinite(result)) throw new Error('Invalid expression');
  return result;
}

let sock;
let reconnectTimer;
let reconnecting = false;
async function start() {
  const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
  const { version } = await fetchLatestBaileysVersion();
  sock = makeWASocket({
    version, auth: state, logger: pino({ level: 'silent' }),
    browser: [CONFIG.name, 'Chrome', '1.0.0'],
    markOnlineOnConnect: false,
    syncFullHistory: false
  });
  sock.ev.on('creds.update', saveCreds);

  if (!state.creds.registered && CONFIG.pairingNumber) {
    setTimeout(async () => {
      try {
        const code = await sock.requestPairingCode(CONFIG.pairingNumber);
        console.log(`\nPair X-BOT by entering this code in WhatsApp: ${code?.match(/.{1,4}/g)?.join('-') || code}\n`);
      } catch (e) {
        console.error('Could not request pairing code:', e.message);
        console.error('QR pairing will remain available.');
      }
    }, 3000);
  }
  sock.ev.on('connection.update', async update => {
    const { connection, lastDisconnect, qr } = update;
    if (qr) qrcode.generate(qr, { small: true });
    if (connection === 'open') {
      reconnecting = false;
      console.log(`${CONFIG.name} connected. Uptime timer started.`);
    }
    if (connection === 'close') {
      const status = lastDisconnect?.error?.output?.statusCode;
      console.error('WhatsApp connection closed:', status || 'unknown');
      if (status !== DisconnectReason.loggedOut && !reconnecting) {
        reconnecting = true;
        clearTimeout(reconnectTimer);
        reconnectTimer = setTimeout(() => start().catch(e => {
          console.error('Reconnect failed:', e.message); reconnecting = false;
        }), 3000);
      } else if (status === DisconnectReason.loggedOut) {
        console.error('Logged out. Remove the session folder only if you intentionally want to pair again.');
      }
    }
  });

  sock.ev.on('group-participants.update', async ({ id, participants, action }) => {
    try {
      if (action === 'add' && db.welcome.includes(id)) {
        for (const p of participants) await sock.sendMessage(id, {
          text: `👋 Welcome @${jidNumber(p)}! Type ${CONFIG.prefix}menu to see commands.`,
          mentions: [p]
        });
      }
      if (action === 'remove' && db.goodbye.includes(id)) {
        for (const p of participants) await sock.sendMessage(id, {
          text: `Goodbye @${jidNumber(p)}.`, mentions: [p]
        });
      }
    } catch (e) { console.error('Participant update:', e.message); }
  });

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify') return;
    for (const msg of messages) {
      try { await handleMessage(msg); }
      catch (e) { console.error('Message handler:', e.message); }
    }
  });
}

async function handleMessage(msg) {
  if (!msg.message || msg.key.remoteJid === 'status@broadcast') return;
  const jid = msg.key.remoteJid;
  const group = jid.endsWith('@g.us');
  const sender = msg.key.fromMe
    ? `${CONFIG.owner}@s.whatsapp.net`
    : (group ? msg.key.participant : jid);
  const number = jidNumber(sender);
  const owner = msg.key.fromMe || isAdminNumber(number);
  const body = msg.message.conversation
    || msg.message.extendedTextMessage?.text
    || msg.message.imageMessage?.caption
    || msg.message.videoMessage?.caption || '';
  if (!body) return;

  if (db.afk[number] && number !== CONFIG.owner) {
    delete db.afk[number];
    saveDB();
    await sock.sendMessage(jid, { text: `👋 Welcome back. AFK status removed.` }, { quoted: msg });
  }
  let metadata, botAdmin = false, groupAdmin = false;
  if (group) {
    try {
      metadata = await sock.groupMetadata(jid);
      const me = jidNumber(sock.user?.id);
      const admins = metadata.participants.filter(p => p.admin).map(p => jidNumber(p.id));
      botAdmin = admins.includes(me);
      groupAdmin = admins.includes(number);
    } catch {}
  }
  const power = owner || groupAdmin;
  const ctx = msg.message.extendedTextMessage?.contextInfo || {};
  const target = ctx.mentionedJid?.[0] || ctx.participant;
  if (target && db.afk[jidNumber(target)]) {
    await sock.sendMessage(jid, {
      text: `💤 @${jidNumber(target)} is AFK: ${db.afk[jidNumber(target)]}`,
      mentions: [target]
    }, { quoted: msg });
  }
  const reply = text => sock.sendMessage(jid, { text }, { quoted: msg });
  const sendImage = (buffer, caption) => sock.sendMessage(jid, { image: buffer, caption }, { quoted: msg });

  // Group protections run before command parsing.
  if (group && !power && botAdmin) {
    if (db.antilink.includes(jid) && /(https?:\/\/|chat\.whatsapp\.com\/)/i.test(body)) {
      await sock.sendMessage(jid, { delete: msg.key });
      await reply(`🚫 @${number}, links are disabled in this group.`);
      await sock.groupParticipantsUpdate(jid, [sender], 'remove');
      return;
    }
    if (db.antibadword.includes(jid) && db.badwords.some(w => body.toLowerCase().includes(w))) {
      await sock.sendMessage(jid, { delete: msg.key });
      await sock.sendMessage(jid, { text: `⚠️ @${number}, please keep the chat respectful.`, mentions: [sender] });
      return;
    }
  }

  const prefix = CONFIG.prefix;
  if (!body.toLowerCase().startsWith(prefix.toLowerCase())) return;
  if (db.mode === 'private' && !owner) return;
  const tokens = body.slice(prefix.length).trim().split(/\s+/);
  const cmd = (tokens.shift() || '').toLowerCase();
  const args = tokens;
  const full = args.join(' ');
  if (!cmd) return reply(menuText());
  if (db.custom[cmd]) return reply(db.custom[cmd]);

  if (cmd === 'menu' || cmd === 'help') {
    const cat = (args[0] || '').toLowerCase();
    return reply(menus[cat] ? `*${cat.toUpperCase()} COMMANDS*\n${menus[cat]}` : menuText());
  }
  if (cmd === 'ping') return reply(`🏓 Pong! ${CONFIG.name} is online.\nUptime: ${uptime()}`);
  if (cmd === 'alive') return reply(`✅ ${CONFIG.name} v4.0 is online.\nMode: ${db.mode}\nUptime: ${uptime()}`);
  if (cmd === 'runtime') return reply(`⏱️ ${uptime()}`);
  if (cmd === 'owner') return reply(`👑 Owner: ${CONFIG.owner || 'Set OWNER_NUMBER in environment'}`);
  if (cmd === 'say') return full ? reply(full) : reply(`Usage: ${prefix}say hello`);
  if (cmd === 'mode') {
    if (!owner) return reply('⛔ Super-admin only.');
    const mode = args[0]?.toLowerCase();
    if (!['public', 'private'].includes(mode)) return reply(`Usage: ${prefix}mode public|private`);
    db.mode = mode; saveDB(); return reply(`Mode changed to ${mode}.`);
  }
  if (cmd === 'addcmd') {
    if (!owner) return reply('⛔ Super-admin only.');
    const [name, ...response] = full.split('|');
    if (!name?.trim() || !response.length) return reply(`Usage: ${prefix}addcmd hello | Hello there!`);
    db.custom[name.trim().toLowerCase()] = response.join('|').trim(); saveDB();
    return reply(`Saved ${prefix}${name.trim().toLowerCase()}.`);
  }
  if (cmd === 'delcmd') {
    if (!owner) return reply('⛔ Super-admin only.');
    const name = args[0]?.toLowerCase();
    if (!name || !db.custom[name]) return reply('Custom command not found.');
    delete db.custom[name]; saveDB(); return reply(`Deleted ${prefix}${name}.`);
  }
  if (cmd === 'listcmd') return reply(Object.keys(db.custom).length
    ? Object.keys(db.custom).map(x => `${prefix}${x}`).join('\n') : 'No custom commands saved.');
  if (cmd === 'broadcast' || cmd === 'bc') {
    if (!owner) return reply('⛔ Super-admin only.');
    if (!full) return reply(`Usage: ${prefix}broadcast message`);
    const groups = await sock.groupFetchAllParticipating();
    let sent = 0;
    for (const id of Object.keys(groups)) {
      try { await sock.sendMessage(id, { text: `📢 *Announcement*\n\n${full}` }); sent++; }
      catch (e) { console.error('Broadcast failed for a group:', e.message); }
    }
    return reply(`Broadcast sent to ${sent} groups.`);
  }

  if (cmd === 'ai' || cmd === 'gpt') {
    if (!full) return reply(`Usage: ${prefix}ai explain photosynthesis`);
    await reply('🤖 Thinking...');
    try { return reply(`🤖 *X-AI*\n\n${await ai(`You are X-BOT, a helpful assistant. Answer clearly: ${full}`)}`); }
    catch { return reply('AI service is unavailable right now. Try again later.'); }
  }
  if (cmd === 'imagine' || cmd === 'flux') {
    if (!full) return reply(`Usage: ${prefix}imagine a futuristic Lagos skyline`);
    await reply('🎨 Creating image...');
    try { return sendImage(await imageBuffer(full), `🎨 ${full}`); }
    catch { return reply('Image service failed or timed out. Try again later.'); }
  }
  if (cmd === 'play' || cmd === 'song' || cmd === 'ytsearch') {
    if (!full) return reply(`Usage: ${prefix}${cmd} song or artist`);
    try {
      const result = await yts(full);
      const videos = result.videos.slice(0, 5);
      if (!videos.length) return reply('No YouTube results found.');
      return reply(videos.map((v, i) => `${i + 1}. ${v.title}\n${v.url}\nDuration: ${v.timestamp}`).join('\n\n'));
    } catch { return reply('YouTube search failed.'); }
  }

  if (cmd === 'sticker' || cmd === 's') {
    const image = msg.message.imageMessage;
    const quotedImage = ctx.quotedMessage?.imageMessage;
    if (!image && !quotedImage) return reply(`Reply to an image with ${prefix}sticker, or caption an image with it.`);
    try {
      const mediaMsg = image ? msg : { key: { ...msg.key, id: ctx.stanzaId, remoteJid: jid, participant: ctx.participant }, message: ctx.quotedMessage };
      const media = await sock.downloadMediaMessage(mediaMsg, 'buffer', {});
      return sock.sendMessage(jid, { sticker: media }, { quoted: msg });
    } catch { return reply('Could not create sticker from that image.'); }
  }

  if (cmd === 'antilink' || cmd === 'antibadword' || cmd === 'welcome' || cmd === 'goodbye') {
    if (!group) return reply('Use this command inside a group.');
    if (!power) return reply('Group-admin or super-admin permission required.');
    const listName = cmd === 'antilink' ? 'antilink' : cmd === 'antibadword' ? 'antibadword' : cmd;
    if (!['on', 'off'].includes(args[0])) return reply(`Usage: ${prefix}${cmd} on|off`);
    if (args[0] === 'on' && !db[listName].includes(jid)) db[listName].push(jid);
    if (args[0] === 'off') db[listName] = db[listName].filter(x => x !== jid);
    saveDB(); return reply(`${cmd} ${args[0].toUpperCase()}.`);
  }
  if (['kick', 'promote', 'demote', 'warn', 'warnings', 'resetwarn'].includes(cmd)) {
    if (!group) return reply('This command works in groups only.');
    if (!power) return reply('Group-admin or super-admin permission required.');
    if (!target) return reply(`Mention or reply to a user. Example: ${prefix}${cmd} @user`);
    if (['kick', 'promote', 'demote'].includes(cmd)) {
      if (!botAdmin) return reply('Make X-BOT a group admin first.');
      const action = cmd === 'kick' ? 'remove' : cmd;
      await sock.groupParticipantsUpdate(jid, [target], action);
      return reply(`${cmd} completed.`);
    }
    const key = `${jid}:${target}`;
    if (cmd === 'warn') {
      db.warnings[key] = (db.warnings[key] || 0) + 1; saveDB();
      if (db.warnings[key] >= 3) {
        db.warnings[key] = 0; saveDB();
        if (botAdmin) await sock.groupParticipantsUpdate(jid, [target], 'remove');
        return reply('Third warning reached. Warnings reset; removal attempted.');
      }
      return reply(`⚠️ Warning ${db.warnings[key]}/3.`);
    }
    if (cmd === 'warnings') return reply(`Warnings: ${db.warnings[key] || 0}/3.`);
    delete db.warnings[key]; saveDB(); return reply('Warnings reset.');
  }
  if (cmd === 'mute' || cmd === 'unmute') {
    if (!group || !power) return reply('Use in a group as an admin.');
    await sock.groupSettingUpdate(jid, cmd === 'mute' ? 'announcement' : 'not_announcement');
    return reply(cmd === 'mute' ? 'Group set to admins-only.' : 'Group opened to all members.');
  }
  if (cmd === 'tagall') {
    if (!group || !power) return reply('Group-admin permission required.');
    const meta = metadata || await sock.groupMetadata(jid);
    const mentions = meta.participants.map(p => p.id);
    return sock.sendMessage(jid, { text: full || '📢 Attention everyone', mentions }, { quoted: msg });
  }
  if (cmd === 'rules') return reply('📜 Group rules:\n1. Respect everyone.\n2. No spam or scams.\n3. Follow admin instructions.\n4. Ask before sharing promotional links.');
  if (cmd === 'joke') return reply(pick(['Why did the computer get cold? It left its Windows open. 😂', 'Why was the maths book sad? It had too many problems. 😂', 'I told my phone I needed space. It deleted my photos. 😭']));
  if (cmd === 'quote') return reply('“Great things are done by a series of small things brought together.” — Vincent van Gogh');
  if (cmd === 'fact') return reply('💡 Honey can remain edible for a very long time when sealed and stored properly.');
  if (cmd === 'coin' || cmd === 'flip') return reply(Math.random() < .5 ? '🪙 Heads' : '🪙 Tails');
  if (cmd === 'dice' || cmd === 'roll') return reply(`🎲 ${Math.floor(Math.random() * 6) + 1}`);
  if (cmd === '8ball') return reply(pick(['Yes ✅', 'No ❌', 'Maybe 🤔', 'Definitely! 🔥', 'Ask again later.']));
  if (cmd === 'rps') {
    const user = (args[0] || '').toLowerCase(), bot = pick(['rock', 'paper', 'scissors']);
    if (!['rock', 'paper', 'scissors'].includes(user)) return reply(`Usage: ${prefix}rps rock|paper|scissors`);
    const result = user === bot ? 'Draw!' :
      ({ rock: 'scissors', paper: 'rock', scissors: 'paper' }[user] === bot ? 'You win!' : 'I win!');
    return reply(`You: ${user}\nX-BOT: ${bot}\n${result}`);
  }
  if (cmd === 'choose' || cmd === 'pick' || cmd === 'random') {
    const choices = full.split(',').map(x => x.trim()).filter(Boolean);
    return reply(`🎲 ${pick(choices.length ? choices : ['Yes', 'No', 'Maybe'])}`);
  }
  if (cmd === 'calc' || cmd === 'calculator') {
    try { return reply(`🧮 ${safeCalc(full)}`); }
    catch (e) { return reply(`Calculator error: ${e.message}. Example: ${prefix}calc 12*(4+2)`); }
  }
  if (cmd === 'base64') return reply(Buffer.from(full, 'utf8').toString('base64'));
  if (cmd === 'reverse') return reply([...full].reverse().join(''));
  if (cmd === 'count') return reply(`Words: ${full.trim() ? full.trim().split(/\s+/).length : 0}\nCharacters: ${full.length}`);
  if (cmd === 'translate') {
    if (!full) return reply(`Usage: ${prefix}translate hello`);
    try {
      const r = await externalText('https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=en&dt=t&q=' + encodeURIComponent(full));
      const d = await r.json();
      const translated = d?.[0]?.map(part => part?.[0]).filter(Boolean).join('');
      if (!translated) throw new Error('No translation');
      return reply(`🌐 ${translated}`);
    } catch { return reply('Translation service unavailable.'); }
  }
  if (cmd === 'weather') {
    const city = full || 'Lagos';
    try {
      const r = await externalText(`https://wttr.in/${encodeURIComponent(city)}?format=j1`);
      const d = await r.json(), c = d.current_condition?.[0];
      if (!c) throw new Error('No weather data');
      return reply(`🌤️ ${city}\n${c.temp_C}°C, ${c.weatherDesc?.[0]?.value || 'Unknown'}\nHumidity: ${c.humidity}%`);
    } catch { return reply('Weather service unavailable.'); }
  }
  if (cmd === 'wiki') {
    if (!full) return reply(`Usage: ${prefix}wiki topic`);
    try {
      const r = await externalText(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(full)}`);
      const d = await r.json();
      return reply(`📚 *${d.title || full}*\n\n${(d.extract || 'No summary found.').slice(0, 1800)}`);
    } catch { return reply('Wikipedia lookup failed.'); }
  }
  if (cmd === 'qr') {
    if (!full) return reply(`Usage: ${prefix}qr text or link`);
    const url = `https://api.qrserver.com/v1/create-qr-code/?size=400x400&data=${encodeURIComponent(full)}`;
    try { return sock.sendMessage(jid, { image: { url }, caption: `QR code: ${full}` }, { quoted: msg }); }
    catch { return reply('QR generation failed.'); }
  }
  if (cmd === 'afk') {
    db.afk[number] = full || 'AFK'; saveDB(); return reply(`💤 AFK enabled: ${db.afk[number]}`);
  }
  if (cmd === 'back') {
    delete db.afk[number]; saveDB(); return reply('Welcome back. AFK disabled.');
  }
  if (cmd === 'privacy') return reply('X-BOT stores its WhatsApp session and bot settings locally in the session/ and data/ folders. Never share those folders.');
  return reply(`Unknown command: ${prefix}${cmd}\nType ${prefix}menu.`);
}

process.on('unhandledRejection', e => console.error('Unhandled rejection:', e));
process.on('uncaughtException', e => console.error('Uncaught exception:', e));
start().catch(e => { console.error('Startup failed:', e); process.exitCode = 1; });
