import { once } from "node:events";
import { createServer } from "node:http";
import { type WebSocket, WebSocketServer } from "ws";

/** More than any drawing has. */
const MOST = 16 * 1024 * 1024;

export type Door = { port: number; close: () => void };
/** What becomes of a connection to this path. Undefined: it is not let in. */
type Welcome = (path: string) => ((socket: WebSocket) => void) | undefined;

/** Takes connections of this computer's own pages, on the first of these ports that is free. */
export async function openDoor(ports: Iterable<number>, welcome: Welcome): Promise<Door> {
  const sockets = new WebSocketServer({ noServer: true, maxPayload: MOST });
  const server = createServer((_, answer) => void answer.writeHead(404).end("Not found"));
  server.on("upgrade", (request, socket, head) => {
    const enter = welcome((request.url ?? "").slice(1));
    if (!enter) return void socket.end("HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n");
    sockets.handleUpgrade(request, socket, head, (page) => {
      // It closes after one, and that is heard.
      page.on("error", () => {});
      enter(page);
    });
  });
  for (const port of ports)
    try {
      server.listen(port, "127.0.0.1");
      await once(server, "listening");
      return {
        port,
        close: () => {
          for (const page of sockets.clients) page.terminate();
          server.close();
          server.closeAllConnections();
        },
      };
    } catch (error) {
      if ((error as { code?: string }).code !== "EADDRINUSE") throw error;
    }
  throw new Error("Too many programs show simulators already");
}
