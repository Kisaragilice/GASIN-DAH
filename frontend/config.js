/* =========================================================
   Rumah Tumbuh AI — config.js
   Tentukan base URL API.

   Development (python3 -m http.server 5500):  -> http://<host>:4000/api
   Deployment (nginx di balik /api):           -> /api
   Override manual: set window.RT_CONFIG = { API_BASE: '...' } sebelum script ini.
   ========================================================= */
(function (global) {
  'use strict';

  const host = global.location.hostname;
  const port = global.location.port;
  const protocol = global.location.protocol;
  // 8080 sengaja tidak masuk: di deployment, port 8080 adalah nginx yang
  // mem-proxy /api ke backend, jadi browser harus memakai origin yang sama.
  const devPorts = ['5500', '3000', '5173', '5174'];

  let base;
  if (protocol === 'file:') {
    base = 'http://localhost:4000/api';
  } else if (devPorts.includes(port)) {
    base = `${protocol}//${host}:4000/api`;
  } else {
    base = `${global.location.origin}/api`;
  }

  const existing = global.RT_CONFIG || {};
  global.RT_CONFIG = Object.assign({ API_BASE: base, REQUEST_TIMEOUT_MS: 60000 }, existing);
})(window);
