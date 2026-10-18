function openEventStream(req, res, { pingMs = 20_000 } = {}) {
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
  const closeHandlers = [];
  const ping = setInterval(() => res.write(': ping\n\n'), pingMs);
  req.on('close', () => {
    clearInterval(ping);
    closeHandlers.forEach((fn) => fn());
  });
  return {
    push(type, data) {
      res.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`);
    },
    onClose(fn) {
      closeHandlers.push(fn);
    },
  };
}

module.exports = { openEventStream };
