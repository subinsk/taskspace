import { WebSocket, WebSocketServer } from 'ws';
import { SocketEvent } from '../shared/sync';

class SocketService {
    private wss: WebSocketServer | null = null;
    private clients: Set<WebSocket> = new Set();

    init(server: any) {
        this.wss = new WebSocketServer({ server });

        this.wss.on('connection', (ws) => {
            console.log('Client connected to WebSocket');
            this.clients.add(ws);

            ws.on('close', () => {
                this.clients.delete(ws);
                console.log('Client disconnected');
            });

            // Send ack
            ws.send(JSON.stringify({ type: 'CONNECTION_ACK', timestamp: Date.now() }));
        });
    }

    broadcast(event: SocketEvent) {
        if (!this.wss) return;

        const payload = JSON.stringify(event);
        this.clients.forEach(client => {
            if (client.readyState === WebSocket.OPEN) {
                client.send(payload);
            }
        });
    }
}

export const socketService = new SocketService();
