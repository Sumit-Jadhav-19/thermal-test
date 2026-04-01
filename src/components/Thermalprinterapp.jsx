import { useRef, useState, useCallback } from "react";

// ─── ESC/POS Builder ────────────────────────────────────────────────────────
const ESC = 0x1b;
const GS = 0x1d;

class EscPosBuilder {
  constructor(lineWidth = 32) {
    this.lineWidth = lineWidth;
    this.chunks = [];
    this.encoder = new TextEncoder();
  }
  _push(bytes) { this.chunks.push(bytes); return this; }
  _text(str)   { return this._push(this.encoder.encode(str)); }

  init()  { return this._push(new Uint8Array([ESC, 0x40])); }
  feed(n) { return this._push(new Uint8Array([ESC, 0x64, n ?? 3])); }
  cut()   { return this._push(new Uint8Array([GS, 0x56, 0x41, 0x10])); }
  beep()  { return this._push(new Uint8Array([ESC, 0x42, 0x03, 0x02])); }

  bold(on)  { return this._push(new Uint8Array([ESC, 0x45, on ? 1 : 0])); }
  align(a)  {
    const map = { left: 0, center: 1, right: 2 };
    return this._push(new Uint8Array([ESC, 0x61, map[a] ?? 0]));
  }
  size(s) {
    const map = { normal: 0x00, double: 0x11, wide: 0x10, tall: 0x01 };
    return this._push(new Uint8Array([GS, 0x21, map[s] ?? 0x00]));
  }
  divider(char = "-") {
    return this._text(char.repeat(this.lineWidth) + "\n");
  }
  row(left, right) {
    const pad = Math.max(1, this.lineWidth - left.length - right.length);
    return this._text(left + " ".repeat(pad) + right + "\n");
  }
  text(str) { return this._text(str + "\n"); }
  centerText(str) {
    const pad = Math.max(0, Math.floor((this.lineWidth - str.length) / 2));
    return this._text(" ".repeat(pad) + str + "\n");
  }

  build() {
    const len = this.chunks.reduce((s, c) => s + c.length, 0);
    const buf = new Uint8Array(len);
    let off = 0;
    this.chunks.forEach((c) => { buf.set(c, off); off += c.length; });
    return buf;
  }
}

// ─── Vendor IDs ─────────────────────────────────────────────────────────────
const VENDOR_IDS = [
  { vendorId: 0x04b8 }, // Epson
  { vendorId: 0x0519 }, // Star Micronics
  { vendorId: 0x1504 }, // Bixolon
  { vendorId: 0x0fe6 }, // ICS / Generic
  { vendorId: 0x6868 }, // Rongta
  { vendorId: 0x0dd4 }, // Custom America
  { vendorId: 0x28e9 }, // Generic POS
];

// ─── Hook ────────────────────────────────────────────────────────────────────
function useThermalPrinter() {
  const deviceRef   = useRef(null);
  const endpointRef = useRef(null);
  const [status, setStatus]         = useState("disconnected");
  const [deviceName, setDeviceName] = useState("");
  const [logs, setLogs]             = useState([]);

  const addLog = useCallback((msg, type = "info") => {
    const time = new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    setLogs((prev) => [...prev.slice(-49), { msg, type, time }]);
  }, []);

  const connect = useCallback(async () => {
    if (!navigator.usb) {
      addLog("Web USB not supported. Use Chrome or Edge.", "error");
      return;
    }
    setStatus("connecting");
    addLog("Requesting USB device…");
    try {
      const device = await navigator.usb.requestDevice({ filters: VENDOR_IDS });
      await device.open();
      if (device.configuration === null) await device.selectConfiguration(1);
      await device.claimInterface(0);
      const iface    = device.configuration.interfaces[0];
      const endpoint = iface.alternates[0].endpoints.find((e) => e.direction === "out");
      deviceRef.current   = device;
      endpointRef.current = endpoint;
      const name = `${device.manufacturerName ?? ""} ${device.productName ?? "USB Printer"}`.trim();
      setDeviceName(name);
      setStatus("connected");
      addLog(`Connected: ${name}`, "success");
    } catch (err) {
      setStatus("disconnected");
      addLog(`Connection failed: ${err.message}`, "error");
    }
  }, [addLog]);

  const disconnect = useCallback(async () => {
    try { await deviceRef.current?.close(); } catch {}
    deviceRef.current = endpointRef.current = null;
    setStatus("disconnected");
    setDeviceName("");
    addLog("Printer disconnected.");
  }, [addLog]);

  const sendBuffer = useCallback(async (buffer) => {
    if (!deviceRef.current || !endpointRef.current) {
      addLog("Printer not connected.", "error");
      return false;
    }
    try {
      await deviceRef.current.transferOut(endpointRef.current.endpointNumber, buffer);
      return true;
    } catch (err) {
      addLog(`Send error: ${err.message}`, "error");
      return false;
    }
  }, [addLog]);

  // ── TEST PRINT ─────────────────────────────────────────────────────────────
  const testPrint = useCallback(async () => {
    addLog("Building test print…");
    const now = new Date();
    const dateStr = now.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
    const timeStr = now.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", second: "2-digit" });

    const b = new EscPosBuilder(32);

    b.init()
     // Header
     .align("center")
     .size("double").bold(true).text("TEST PRINT")
     .size("normal").bold(false)
     .text("Web USB Printer")
     .divider("=")

     // Device info
     .align("left")
     .bold(true).text("Printer Info").bold(false)
     .divider()
     .row("Device:", deviceName.slice(0, 18) || "Unknown")
     .row("Status:", "Connected OK")
     .row("Interface:", "Web USB API")
     .divider()

     // Date & time
     .bold(true).text("Print Details").bold(false)
     .divider()
     .row("Date:", dateStr)
     .row("Time:", timeStr)
     .divider()

     // Character test
     .bold(true).text("Character Test").bold(false)
     .divider()
     .text("ABCDEFGHIJKLMNOPQRSTUVWXYZ")
     .text("abcdefghijklmnopqrstuvwxyz")
     .text("0123456789  !@#$%^&*()")
     .divider()

     // Alignment test
     .bold(true).text("Alignment Test").bold(false)
     .divider()
     .align("left").text("Left aligned")
     .align("center").text("Center aligned")
     .align("right").text("Right aligned")
     .align("left")
     .divider()

     // Size test
     .bold(true).text("Size Test").bold(false)
     .divider()
     .size("normal").text("Normal size text")
     .size("wide").text("Wide size")
     .size("double").text("Double size")
     .size("normal")
     .divider()

     // Footer
     .align("center")
     .text(" ")
     .bold(true).text("** PRINTER OK **").bold(false)
     .text("All systems go!")
     .divider("=")
     .text(" ")

     // Feed & cut
     .feed(4)
     .cut();

    const buf = b.build();
    addLog(`Sending ${buf.length} bytes…`);
    const ok = await sendBuffer(buf);
    if (ok) addLog("Test print sent successfully!", "success");
  }, [addLog, sendBuffer, deviceName]);

  return { connect, disconnect, testPrint, status, deviceName, logs };
}

// ─── Styles ──────────────────────────────────────────────────────────────────
const styles = `
  @import url('https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;700&family=Syne:wght@400;600;700;800&display=swap');

  *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }

  body {
    font-family: 'Syne', sans-serif;
    background: #0c0c0f;
    color: #e8e6df;
    min-height: 100vh;
  }

  .app {
    max-width: 520px;
    margin: 0 auto;
    padding: 2rem 1.25rem 4rem;
  }

  .header {
    margin-bottom: 2.5rem;
  }

  .header-label {
    font-family: 'JetBrains Mono', monospace;
    font-size: 11px;
    letter-spacing: 0.15em;
    color: #5a9cf5;
    text-transform: uppercase;
    margin-bottom: 0.5rem;
  }

  .header h1 {
    font-size: 2rem;
    font-weight: 800;
    color: #fff;
    line-height: 1.1;
  }

  .header h1 span {
    color: #5a9cf5;
  }

  .card {
    background: #16161a;
    border: 1px solid #252530;
    border-radius: 16px;
    padding: 1.5rem;
    margin-bottom: 1rem;
  }

  .card-title {
    font-size: 11px;
    font-family: 'JetBrains Mono', monospace;
    letter-spacing: 0.12em;
    text-transform: uppercase;
    color: #555568;
    margin-bottom: 1rem;
  }

  /* Status row */
  .status-row {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-bottom: 1.25rem;
  }

  .dot {
    width: 10px;
    height: 10px;
    border-radius: 50%;
    flex-shrink: 0;
  }
  .dot.disconnected { background: #e24b4b; box-shadow: 0 0 0 3px rgba(226,75,75,.15); }
  .dot.connecting   { background: #f0a500; box-shadow: 0 0 0 3px rgba(240,165,0,.15); animation: blink 1s infinite; }
  .dot.connected    { background: #3db060; box-shadow: 0 0 0 3px rgba(61,176,96,.15); }

  @keyframes blink { 0%,100%{opacity:1} 50%{opacity:.3} }

  .status-text {
    font-size: 14px;
    color: #c0bdb5;
    flex: 1;
  }
  .status-text strong { color: #fff; }

  .badge {
    font-family: 'JetBrains Mono', monospace;
    font-size: 11px;
    padding: 3px 10px;
    border-radius: 20px;
    font-weight: 700;
    letter-spacing: 0.05em;
  }
  .badge.disconnected { background: rgba(226,75,75,.12); color: #e24b4b; border: 1px solid rgba(226,75,75,.25); }
  .badge.connecting   { background: rgba(240,165,0,.12);  color: #f0a500; border: 1px solid rgba(240,165,0,.25); }
  .badge.connected    { background: rgba(61,176,96,.12);  color: #3db060; border: 1px solid rgba(61,176,96,.25); }

  /* Buttons */
  .btn-connect {
    width: 100%;
    padding: 13px;
    border-radius: 10px;
    border: 1px solid #2e2e3e;
    background: #1e1e28;
    color: #c0bdb5;
    font-family: 'Syne', sans-serif;
    font-size: 14px;
    font-weight: 600;
    cursor: pointer;
    transition: all .18s;
    letter-spacing: 0.02em;
  }
  .btn-connect:hover:not(:disabled) {
    background: #252532;
    border-color: #3a3a50;
    color: #fff;
  }
  .btn-connect:disabled { opacity: .45; cursor: not-allowed; }

  .btn-disconnect {
    width: 100%;
    padding: 10px;
    border-radius: 10px;
    border: 1px solid rgba(226,75,75,.25);
    background: rgba(226,75,75,.07);
    color: #e24b4b;
    font-family: 'Syne', sans-serif;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
    transition: all .18s;
    margin-top: 8px;
  }
  .btn-disconnect:hover {
    background: rgba(226,75,75,.14);
    border-color: rgba(226,75,75,.4);
  }

  /* TEST PRINT button — the hero */
  .btn-test {
    width: 100%;
    padding: 18px;
    border-radius: 14px;
    border: none;
    background: linear-gradient(135deg, #1a4fd6 0%, #5a9cf5 100%);
    color: #fff;
    font-family: 'Syne', sans-serif;
    font-size: 17px;
    font-weight: 800;
    cursor: pointer;
    transition: all .2s;
    letter-spacing: 0.03em;
    position: relative;
    overflow: hidden;
  }
  .btn-test::after {
    content: '';
    position: absolute;
    inset: 0;
    background: rgba(255,255,255,0);
    transition: background .2s;
  }
  .btn-test:hover::after  { background: rgba(255,255,255,.08); }
  .btn-test:active { transform: scale(0.98); }
  .btn-test:disabled {
    background: #1e1e28;
    color: #444;
    cursor: not-allowed;
  }
  .btn-test:disabled::after { display: none; }

  .btn-test-inner {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 10px;
    position: relative;
    z-index: 1;
  }

  .printer-icon {
    width: 22px;
    height: 22px;
    flex-shrink: 0;
  }

  .hint {
    font-size: 12px;
    color: #404050;
    text-align: center;
    margin-top: 10px;
    font-family: 'JetBrains Mono', monospace;
  }

  /* Log */
  .log-wrap {
    max-height: 180px;
    overflow-y: auto;
    scrollbar-width: thin;
    scrollbar-color: #252530 transparent;
  }
  .log-line {
    font-family: 'JetBrains Mono', monospace;
    font-size: 11.5px;
    padding: 4px 0;
    border-bottom: 1px solid #1c1c24;
    display: flex;
    gap: 10px;
    line-height: 1.5;
  }
  .log-line:last-child { border-bottom: none; }
  .log-time { color: #404050; flex-shrink: 0; }
  .log-line.info    .log-msg { color: #7070a0; }
  .log-line.success .log-msg { color: #3db060; }
  .log-line.error   .log-msg { color: #e24b4b; }

  .empty-log {
    font-family: 'JetBrains Mono', monospace;
    font-size: 12px;
    color: #333344;
    text-align: center;
    padding: 1rem 0;
  }

  /* What gets printed preview */
  .preview {
    background: #fff;
    border-radius: 4px;
    padding: 1rem;
    font-family: 'JetBrains Mono', monospace;
    font-size: 11px;
    color: #111;
    line-height: 1.6;
    white-space: pre;
    overflow-x: auto;
    border: 1px solid #e0e0e0;
  }
`;

// ─── Component ───────────────────────────────────────────────────────────────
export default function ThermalPrinterApp() {
  const { connect, disconnect, testPrint, status, deviceName, logs } = useThermalPrinter();
  const [printing, setPrinting] = useState(false);

  async function handleTestPrint() {
    setPrinting(true);
    await testPrint();
    setPrinting(false);
  }

  const previewText =
`================================
         TEST PRINT
      Web USB Printer
================================
Printer Info
--------------------------------
Device:          [Your Printer]
Status:          Connected OK
Interface:       Web USB API
--------------------------------
Print Details
--------------------------------
Date:            DD Mon YYYY
Time:            HH:MM:SS
--------------------------------
Character Test
--------------------------------
ABCDEFGHIJKLMNOPQRSTUVWXYZ
abcdefghijklmnopqrstuvwxyz
0123456789  !@#$%^&*()
--------------------------------
Alignment Test
--------------------------------
Left aligned
        Center aligned
                  Right aligned
--------------------------------
** PRINTER OK **
   All systems go!
================================`;

  return (
    <>
      <style>{styles}</style>
      <div className="app">

        <div className="header">
          <p className="header-label">React.js · Web USB API</p>
          <h1>Thermal <span>Printer</span></h1>
        </div>

        {/* Connection card */}
        <div className="card">
          <p className="card-title">Connection</p>
          <div className="status-row">
            <span className={`dot ${status}`} />
            <span className="status-text">
              {status === "connected"
                ? <><strong>{deviceName}</strong></>
                : status === "connecting"
                ? "Connecting…"
                : "No printer paired"}
            </span>
            <span className={`badge ${status}`}>
              {status === "connected" ? "Online" : status === "connecting" ? "Wait…" : "Offline"}
            </span>
          </div>

          {status !== "connected" ? (
            <button
              className="btn-connect"
              onClick={connect}
              disabled={status === "connecting"}
            >
              {status === "connecting" ? "Connecting…" : "Pair USB Printer"}
            </button>
          ) : (
            <button className="btn-disconnect" onClick={disconnect}>
              Disconnect printer
            </button>
          )}
        </div>

        {/* Test print card */}
        <div className="card">
          <p className="card-title">Test print</p>
          <button
            className="btn-test"
            onClick={handleTestPrint}
            disabled={status !== "connected" || printing}
          >
            <span className="btn-test-inner">
              <svg className="printer-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="6 9 6 2 18 2 18 9"/>
                <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/>
                <rect x="6" y="14" width="12" height="8"/>
              </svg>
              {printing ? "Printing…" : "Print test page"}
            </span>
          </button>
          <p className="hint">
            {status !== "connected" ? "Connect a printer first" : "Sends a full test page to the printer"}
          </p>
        </div>

        {/* Preview card */}
        <div className="card">
          <p className="card-title">What will print</p>
          <div className="preview">{previewText}</div>
        </div>

        {/* Log card */}
        <div className="card">
          <p className="card-title">Activity log</p>
          {logs.length === 0 ? (
            <p className="empty-log">No activity yet</p>
          ) : (
            <div className="log-wrap">
              {logs.map((l, i) => (
                <div key={i} className={`log-line ${l.type}`}>
                  <span className="log-time">{l.time}</span>
                  <span className="log-msg">{l.msg}</span>
                </div>
              ))}
            </div>
          )}
        </div>

      </div>
    </>
  );
}