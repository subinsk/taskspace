import './config'; // Validate env and load config first
import http from 'http';
import app from './app';
import { config } from './config';
import { socketService } from './services/socketService';

const PORT = config.port;

const server = http.createServer(app);

// Initialize WebSocket Service
socketService.init(server);

server.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
});
