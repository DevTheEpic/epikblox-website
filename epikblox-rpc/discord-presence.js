const { Client } = require('@xhayper/discord-rpc');

let client = null;
let isReady = false;
let retryTimer = null;
let currentDetails = 'Playing EpikBlox';
const startTimestamp = Date.now();

function applyActivity() {
  if (!isReady || !client || !client.user) return;
  client.user
    .setActivity({
      name: 'EPIKBLOX',
      details: 'EPIKBLOX',
      statusDisplayType: 2,
      largeImageKey: 'https://epikblox-website.justusguy421.workers.dev/assets/branding/epikblox-presence.png',
      largeImageText: 'EPIKBLOX',
    })
    .catch(() => {});
}

function scheduleRetry() {
  if (retryTimer) return;
  retryTimer = setInterval(() => {
    if (client) client.login().catch(() => {});
  }, 15000);
}

function start(clientId) {
  if (!clientId) return;
  if (client) return;

  client = new Client({ clientId });

  client.on('ready', () => {
    isReady = true;
    if (retryTimer) {
      clearInterval(retryTimer);
      retryTimer = null;
    }
    applyActivity();
  });

  client.on('disconnected', () => {
    isReady = false;
    scheduleRetry();
  });

  client.login().catch(() => {
    scheduleRetry();
  });
}

function setDetails(details) {
  currentDetails = details || 'Playing EpikBlox';
  applyActivity();
}

function stop() {
  if (retryTimer) {
    clearInterval(retryTimer);
    retryTimer = null;
  }
  if (client) {
    const toDestroy = client;
    client = null;
    isReady = false;
    Promise.resolve()
      .then(() => toDestroy.destroy && toDestroy.destroy())
      .catch(() => {});
  }
}

module.exports = { start, setDetails, stop };
