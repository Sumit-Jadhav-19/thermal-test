import { useThermalPrinter } from "./useThermalPrinter";

const ITEMS = [
  { name: "Coffee",   price: 150 },
  { name: "Sandwich", price: 280 },
];

export default function ReceiptPrinter() {
  const { connect, disconnect, print, status, deviceName } = useThermalPrinter();

  async function handlePrint() {
    const total   = ITEMS.reduce((s, i) => s + i.price, 0);
    const now     = new Date().toLocaleString("en-IN");

    await print([
      { type: "init" },
      { type: "text",    text: "MY STORE",     align: "center", bold: true, size: "double" },
      { type: "text",    text: now,             align: "center" },
      { type: "divider" },
      { type: "text",    text: "Item              Amt", bold: true },
      { type: "divider" },
      ...ITEMS.map(item => ({
        type: "text",
        text: item.name.padEnd(20) + ("₹" + item.price).padStart(8),
      })),
      { type: "divider" },
      { type: "text",    text: "TOTAL".padEnd(20) + ("₹" + total).padStart(8), bold: true },
      { type: "divider" },
      { type: "text",    text: "Thank you!",   align: "center" },
      { type: "feed",    lines: 3 },
      { type: "cut" },
    ]);
  }

  return (
    <div>
      <p>Status: {status} {deviceName && `— ${deviceName}`}</p>

      {status !== "connected" ? (
        <button onClick={connect} disabled={status === "connecting"}>
          {status === "connecting" ? "Connecting…" : "Pair USB Printer"}
        </button>
      ) : (
        <>
          <button onClick={handlePrint}>Print Receipt</button>
          <button onClick={disconnect}>Disconnect</button>
        </>
      )}
    </div>
  );
}