const RETRY_MS = 3000;

export function openSessionStream(getUrl, handlers) {
  let source = null;
  let retry = null;
  let closed = false;

  async function connect() {
    if (closed) return;
    let url;
    try {
      url = await getUrl();
    } catch {
      retry = setTimeout(connect, RETRY_MS);
      return;
    }
    if (closed) return;
    source = new EventSource(url);
    for (const [type, handle] of Object.entries(handlers)) {
      source.addEventListener(type, (e) => handle(JSON.parse(e.data)));
    }
    source.onerror = () => {
      if (source.readyState === EventSource.CLOSED && !closed) retry = setTimeout(connect, RETRY_MS);
    };
  }

  connect();
  return {
    close() {
      closed = true;
      clearTimeout(retry);
      source?.close();
    },
  };
}
