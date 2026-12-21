# X-BOT v4.0

WhatsApp automation bot using Node.js and Baileys.

## Requirements
- Node.js 20+
- Persistent storage for `session/` and `data/`
- A WhatsApp account to link as the bot

## Install
```bash
npm install
```

Set environment variables in your host (or export them in your terminal):
- `PAIRING_NUMBER`: phone number with country code, digits only
- `OWNER_NUMBER`: primary owner number, digits only
- `ADMIN_NUMBERS`: comma-separated super-admin numbers
- `BOT_NAME`: optional, default `X-BOT`
- `PREFIX`: optional, default `x`
- `BOT_MODE`: `public` or `private`

Start:
```bash
npm start
```
Set `PAIRING_NUMBER` to enable an 8-character WhatsApp pairing code. The bot prints a formatted code to the terminal; enter it in WhatsApp > Linked devices > Link with phone number.

If no pairing number is configured, the bot prints a QR code instead. Scan it with WhatsApp > Linked devices. Keep the process running and keep `session/` private and persistent.

## Commands
- General: `xmenu`, `xping`, `xalive`, `xruntime`, `xowner`, `xsay`, `xafk`, `xback`
- AI/media: `xai question`, `ximagine prompt`, `xplay song`, `xytsearch query`, `xsticker` (reply to image)
- Owner: `xmode public|private`, `xaddcmd name | response`, `xdelcmd name`, `xlistcmd`, `xbroadcast message`
- Group admin: `xantilink on|off`, `xantibadword on|off`, `xwelcome on|off`, `xgoodbye on|off`, `xwarn @user`, `xwarnings @user`, `xresetwarn @user`, `xkick @user`, `xpromote @user`, `xdemote @user`, `xmute`, `xunmute`, `xtagall`, `xrules`
- Fun: `xjoke`, `xquote`, `xfact`, `xcoin`, `xdice`, `x8ball`, `xrps rock`
- Tools: `xcalc 12*(4+2)`, `xbase64 text`, `xreverse text`, `xcount text`, `xtranslate text`, `xweather Lagos`, `xwiki topic`, `xqr text`

## Important
This is a functional starter bot with the commands above, not a claim that every command in the earlier v3 menu is implemented. Third-party APIs can change, rate-limit, or fail. Do not use it for spam or unsolicited bulk messaging. Baileys is an unofficial WhatsApp Web client; automated use may carry account restrictions. Only download/share media when you have permission. Never publish the `session/` folder, credentials, or real `.env` file.
