import { createSocket } from "node:dgram";

// Firefox on Windows can discard loopback ICE candidates. Advertise the
// active adapter, but forward only this machine's packets to Docker.
export function localRtc(server, ip) {
  if (!ip || ip === "127.0.0.1") return;
  const listener = createSocket("udp4");
  const peers = new Map();
  function remove(port) {
    const peer = peers.get(port);
    if (!peer) return;
    peers.delete(port);
    peer.socket.close();
  }
  listener.on("message", (packet, remote) => {
    if (remote.address !== ip) return;
    const { port } = remote;
    let peer = peers.get(port);
    if (!peer) {
      if (peers.size >= 128) return;
      const socket = createSocket("udp4");
      peer = { socket, last: Date.now() };
      peers.set(port, peer);
      socket.on("error", () => remove(port));
      socket.on("message", (reply, from) => {
        if (from.address === "127.0.0.1" && from.port === 7882)
          listener.send(reply, port, ip);
      });
    }
    peer.last = Date.now();
    peer.socket.send(packet, 7882, "127.0.0.1");
  });
  listener.on("error", (e) =>
    console.error("LiveKit UDP: controlla LIVEKIT_RTC_IP", e.message),
  );
  // During a Vite restart the previous instance keeps the port until close.
  server.once("listening", () => listener.bind(7882, ip));
  const cleanup = setInterval(() => {
    for (const [port, peer] of peers)
      if (Date.now() - peer.last > 60000) remove(port);
  }, 15000);
  server.once("close", () => {
    clearInterval(cleanup);
    for (const port of peers.keys()) remove(port);
    listener.close();
  });
}
