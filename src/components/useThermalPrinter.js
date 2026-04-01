import { useRef, useState, useCallback } from "react";

const ESC = 0x1B, GS = 0x1D, LF = 0x0A;

// All major thermal printer vendor IDs
const VENDOR_IDS = [
  { vendorId: 0x04b8 }, // Epson
  { vendorId: 0x0519 }, // Star Micronics
  { vendorId: 0x1504 }, // Bixolon
  { vendorId: 0x0fe6 }, // ICS / Generic
  { vendorId: 0x6868 }, // Rongta
  { vendorId: 0x0dd4 }, // Custom America
];

export function useThermalPrinter() {
  const deviceRef   = useRef(null);
  const endpointRef = useRef(null);
  const [status, setStatus]     = useState("disconnected"); // disconnected | connecting | connected
  const [deviceName, setDeviceName] = useState("");

  // ── Connect ─────────────────────────────────────────────
  const connect = useCallback(async () => {
    if (!navigator.usb) throw new Error("Web USB not supported. Use Chrome or Edge.");

    setStatus("connecting");
    try {
      const device = await navigator.usb.requestDevice({ filters: VENDOR_IDS });
      await device.open();
      if (device.configuration === null) await device.selectConfiguration(1);
      await device.claimInterface(0);

      const iface    = device.configuration.interfaces[0];
      const endpoint = iface.alternates[0].endpoints.find(e => e.direction === "out");

      deviceRef.current   = device;
      endpointRef.current = endpoint;

      setDeviceName(`${device.manufacturerName ?? ""} ${device.productName ?? "USB Printer"}`.trim());
      setStatus("connected");
    } catch (err) {
      setStatus("disconnected");
      throw err;
    }
  }, []);

  // ── Disconnect ───────────────────────────────────────────
  const disconnect = useCallback(async () => {
    if (deviceRef.current) {
      try { await deviceRef.current.close(); } catch {}
    }
    deviceRef.current = endpointRef.current = null;
    setStatus("disconnected");
    setDeviceName("");
  }, []);

  // ── Send raw bytes ───────────────────────────────────────
  const send = useCallback(async (buffer) => {
    if (!deviceRef.current || !endpointRef.current) {
      throw new Error("Printer not connected");
    }
    await deviceRef.current.transferOut(endpointRef.current.endpointNumber, buffer);
  }, []);

  // ── Print ────────────────────────────────────────────────
  const print = useCallback(async (commands) => {
    const builder = new EscPosBuilder();
    for (const cmd of commands) {
      switch (cmd.type) {
        case "init":     builder.init();              break;
        case "text":     builder.text(cmd);           break;
        case "divider":  builder.divider(cmd.char);   break;
        case "feed":     builder.feed(cmd.lines ?? 3); break;
        case "cut":      builder.cut();               break;
        case "beep":     builder.beep();              break;
        case "bold":     builder.bold(cmd.on);        break;
        case "align":    builder.align(cmd.value);    break;
        case "size":     builder.size(cmd.value);     break;
      }
    }
    await send(builder.build());
  }, [send]);

  return { connect, disconnect, print, send, status, deviceName };
}

// ── ESC/POS Builder ──────────────────────────────────────────────────────────
export class EscPosBuilder {
  constructor(lineWidth = 32) {
    this.lineWidth = lineWidth;
    this.chunks    = [];
    this.encoder   = new TextEncoder();
  }

  _push(bytes) { this.chunks.push(bytes); return this; }
  _text(str)   { return this._push(this.encoder.encode(str)); }

  init()  { return this._push(new Uint8Array([ESC, 0x40])); }
  feed(n) { return this._push(new Uint8Array([ESC, 0x64, n])); }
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

  // Padded two-column row  e.g.  "Coffee         ₹150"
  row(left, right) {
    const pad = Math.max(1, this.lineWidth - left.length - right.length);
    return this._text(left + " ".repeat(pad) + right + "\n");
  }

  text({ text = "", align = "left", bold = false, size = "normal", newline = true }) {
    if (align !== "left") this.align(align);
    if (bold)             this.bold(true);
    if (size !== "normal") this.size(size);

    this._text(text + (newline ? "\n" : ""));

    if (size !== "normal") this.size("normal");
    if (bold)             this.bold(false);
    if (align !== "left") this.align("left");
    return this;
  }

  build() {
    const len = this.chunks.reduce((s, c) => s + c.length, 0);
    const buf = new Uint8Array(len);
    let off = 0;
    this.chunks.forEach(c => { buf.set(c, off); off += c.length; });
    return buf;
  }
}