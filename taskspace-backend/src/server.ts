import http from 'http';
import app from './app';
import dotenv from 'dotenv';
import { socketService } from './services/socketService';

dotenv.config();

const PORT = process.env.PORT || 3000;

const server = http.createServer(app);

// Initialize WebSocket Service
socketService.init(server);

server.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
});
