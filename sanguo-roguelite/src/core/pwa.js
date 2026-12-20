// PWA 註冊與版本提示（v0.7.0）。
// 不支援 Service Worker（或用 file:// 開啟）時回傳 supported:false，遊戲照常運作，只是沒有離線快取。

/**
 * @param {{ onUpdate?: (st:object) => void }} [o]
 */
export function registerPwa({ onUpdate } = {}) {
  const sw = typeof navigator !== 'undefined' ? navigator.serviceWorker : null;
  const st = {
    supported: !!sw && /^https?:$/.test(location.protocol),
    state: 'unsupported', // unsupported | installing | ready | error
    updateReady: false,
    swVersion: null,
    waiting: null,
    error: null,
    applyUpdate() {
      if (!st.waiting) return false;
      st.reloading = true;
      st.waiting.postMessage('skipWaiting');
      return true;
    },
    describe() {
      if (!st.supported) return '此環境不支援離線快取';
      if (st.state === 'ready') return st.updateReady ? '有新版本可更新' : '已可離線遊玩';
      if (st.state === 'error') return `離線快取失敗（${st.error}）`;
      return '離線快取準備中…';
    },
  };
  if (!st.supported) return st;
  st.state = 'installing';
  const markWaiting = (w) => {
    st.updateReady = true;
    st.waiting = w;
    onUpdate?.(st);
  };
  const watch = (w) => {
    if (!w) return;
    w.addEventListener('statechange', () => {
      if (w.state === 'installed' && sw.controller) markWaiting(w);
      if (w.state === 'activated' && !st.updateReady) st.state = 'ready';
    });
  };
  sw.addEventListener('controllerchange', () => {
    if (st.reloading) location.reload();
    else st.state = 'ready';
  });
  sw.addEventListener('message', (e) => {
    if (e.data?.type === 'version') st.swVersion = e.data.version;
  });
  sw.register('sw.js')
    .then((reg) => {
      if (sw.controller) {
        st.state = 'ready';
        sw.controller.postMessage('version');
      }
      if (reg.waiting && sw.controller) markWaiting(reg.waiting);
      watch(reg.installing);
      reg.addEventListener('updatefound', () => watch(reg.installing));
      st.registration = reg;
    })
    .catch((e) => {
      st.state = 'error';
      st.error = e.message;
    });
  return st;
}
