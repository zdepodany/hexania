// WebSocket s automatickým znovupřipojením. Po výpadku znovu pošle "hello",
// server hráče pozná podle tokenu a vrátí ho do rozehrané hry.
export class Net {
  constructor(onMessage, onStatus) {
    this.onMessage = onMessage;
    this.onStatus = onStatus;
    this.hello = null;
    this.ws = null;
    this.retry = 0;
  }

  connect(hello) {
    this.hello = hello;
    if (this.ws && this.ws.readyState <= 1) {
      this.ws.onclose = null;
      this.ws.close();
    }
    this.open();
  }

  open() {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${proto}://${location.host}/ws`);
    this.ws = ws;
    ws.onopen = () => {
      this.retry = 0;
      this.onStatus?.('online');
      if (this.hello) ws.send(JSON.stringify(this.hello));
    };
    ws.onmessage = (e) => {
      let m;
      try { m = JSON.parse(e.data); } catch { return; }
      this.onMessage(m);
    };
    ws.onclose = () => {
      if (!this.hello) return;
      this.onStatus?.('offline');
      const delay = Math.min(5000, 500 * 2 ** this.retry++);
      setTimeout(() => this.hello && this.open(), delay);
    };
  }

  /** Po úspěšném vstupu do místnosti se při reconnectu připojujeme podle kódu. */
  rejoinAs(code) {
    if (this.hello) this.hello = { ...this.hello, create: false, room: code };
  }

  disconnect() {
    this.hello = null;
    if (this.ws) { this.ws.onclose = null; this.ws.close(); }
    this.ws = null;
  }

  send(msg) {
    const s = JSON.stringify(msg);
    if (this.ws && this.ws.readyState === 1) this.ws.send(s);
  }
}
