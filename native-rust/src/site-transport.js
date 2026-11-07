(() => {
  if (window !== window.top || window.epikNativeTransport) return;
  Object.defineProperty(window, 'epikNativeTransport', {value:Object.freeze({
    postMessage:message => window.__epikSend(JSON.stringify(message)),
    addEventListener:(type,listener) => { if (type === 'message') window.addEventListener('epik-native-reply',listener); }
  })});
})();
