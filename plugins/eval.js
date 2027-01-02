'use strict';

const util = require('util');
const path = require('path');
const { downloadMediaMessage } = require('@whiskeysockets/baileys');
const { Cosmo } = require('../lib');
const { getString, fmt } = require('../lib/lang/lang');
const lang = getString('owner');

const italic = (text) =>
  String(text)
    .split('\n')
    .map((line) => {
      const t = line.trim();
      if (!t) return '';
      return /https?:\/\//.test(t) ? t : `_${t}_`;
    })
    .join('\n');

const send = (sock, jid, msg, text) => sock.sendMessage(jid, { text: italic(text) }, { quoted: msg });
const sendPlain = (sock, jid, msg, text) => sock.sendMessage(jid, { text }, { quoted: msg });

const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;

const EVAL_PARAMS = [
  'sock', 'jid', 'msg', 'require', 'module', 'exports',
  'plugins', 'getAsset', '__dirname', '__filename'
];

function redact(text) {
  let out = String(text);
  for (const [key, value] of Object.entries(process.env)) {
    if (/TOKEN|SECRET|KEY|PASS|SESSION/i.test(key) && value && value.length > 5) {
      out = out.split(value).join('***');
    }
  }
  return out;
}

// contextInfo ethu message type-il aanenkilum edukkum
function getContext(msg) {
  const m = msg.message || {};
  return m[Object.keys(m)[0]]?.contextInfo;
}

// reply cheytha message-inte text
function getQuotedText(ctx) {
  const q = ctx?.quotedMessage;
  if (!q) return '';
  return (
    q.conversation ||
    q.extendedTextMessage?.text ||
    q.imageMessage?.caption ||
    q.videoMessage?.caption ||
    ''
  );
}

const bare = (id) => String(id || '').split(':')[0].split('@')[0];

// quoted text-il ulla "> " allenkil ".eval " prefix kalayum
const stripTrigger = (text) => String(text).replace(/^\s*(?:>|[.!\/#]?eval\b)\s*/i, '');

Cosmo(
  {
    pattern: 'eval',
    fromMe: true,
    desc: () => lang.EVAL_DESC,
    type: 'owner',
    trigger: '>'
  },
  async (m) => {
    const { sock, jid, msg, prefix, plugins } = m;
    let { body } = m;

    if (process.env.ENABLE_EVAL !== 'true') {
      return send(sock, jid, msg, lang.EVAL_IS_DISABLED_SET_ENABLE_EVAL);
    }

    const ctx = getContext(msg);

    // body illenkil: reply cheytha message-inte text code aayi edukkum
    let editKey = null;
    if (!body) {
      const quoted = stripTrigger(getQuotedText(ctx));
      if (quoted) {
        body = quoted;
        const mine = bare(ctx.participant || sock.user?.id) === bare(sock.user?.id);
        if (mine) editKey = { remoteJid: jid, id: ctx.stanzaId, fromMe: true };
      }
    }

    if (!body) {
      return send(sock, jid, msg, fmt(lang.JAVASCRIPT_EVAL_USAGE_1_1_OR_EVAL, { v1: prefix || '.' }));
    }

    const reply = async (text) => {
      let output = redact(text);
      if (output.length > 3000) output = output.slice(0, 3000) + '\n…(truncated)';
      output = output || lang.EMPTY_OUTPUT;
      if (editKey) {
        try {
          return await sock.sendMessage(jid, { text: output, edit: editKey });
        } catch {
          // edit fail aayal normal reply
        }
      }
      return sendPlain(sock, jid, msg, output);
    };

    async function getAsset(url) {
      if (url) {
        const res = await fetch(url);
        return Buffer.from(await res.arrayBuffer());
      }
      if (!ctx?.quotedMessage) throw new Error(lang.REPLY_TO_A_MEDIA_MESSAGE_OR_PASS_A);
      return downloadMediaMessage(
        {
          key: { remoteJid: jid, id: ctx.stanzaId, participant: ctx.participant },
          message: ctx.quotedMessage
        },
        'buffer',
        {}
      );
    }

    const mod = { exports: {} };
    try {
      let fn;
      try {
        fn = new AsyncFunction(...EVAL_PARAMS, `return (${body}\n)`);
      } catch {
        fn = new AsyncFunction(...EVAL_PARAMS, body);
      }

      const value = await fn(
        sock, jid, msg, require, mod, mod.exports, plugins, getAsset,
        path.resolve(__dirname), __filename
      );

      if (value === undefined) return reply('undefined');
      return reply(typeof value === 'string' ? value : util.inspect(value, { depth: 1, breakLength: 80 }));
    } catch (err) {
      return reply(`${err.name}: ${err.message}\n${err.stack?.split('\n')[1] || ''}`);
    }
  }
);

Cosmo(
  {
    pattern: 'exec',
    fromMe: true,
    desc: () => lang.EXEC_DESC,
    type: 'owner'
  },
  async (m) => {
    const { sock, jid, msg, args } = m;
    const cmd = args.join(' ');
    if (!cmd) return send(sock, jid, msg, lang.USAGE_EXEC_COMMAND);
    await send(sock, jid, msg, fmt(lang.EXECUTED, { cmd }));
  }
);
