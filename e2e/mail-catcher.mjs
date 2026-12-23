/**
 * Receives the emails the API sends during tests: SMTP on port 2525, and the received messages as JSON on
 * http://localhost:8025/?to=someone@test.local (newest last). Nothing is delivered anywhere.
 */
import http from 'node:http';
import net from 'node:net';

const messages = [];

const unquote = (text) => Buffer.from(
    text.replace(/=\r?\n/g, '').replace(/=([0-9A-F]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16))), 'latin1');

function decodeHeader(value) {
    return value.replace(/\?=\s+=\?/g, '?==?').replace(/=\?utf-8\?([QB])\?(.*?)\?=/gi, (_, kind, text) =>
        (/b/i.test(kind) ? Buffer.from(text, 'base64') : unquote(text.replace(/_/g, ' '))).toString('utf8'));
}

function parse(raw) {
    const split = raw.indexOf('\r\n\r\n');
    const headers = Object.fromEntries(raw.slice(0, split).replace(/\r\n[ \t]+/g, ' ').split('\r\n')
        .map((line) => [line.slice(0, line.indexOf(':')).toLowerCase(), line.slice(line.indexOf(':') + 1).trim()]));
    const body = raw.slice(split + 4);
    const encoding = headers['content-transfer-encoding']?.toLowerCase();
    const bytes = encoding === 'quoted-printable' ? unquote(body) : Buffer.from(body, encoding === 'base64' ? 'base64' : 'latin1');
    return { subject: decodeHeader(headers.subject ?? ''), text: bytes.toString('utf8') };
}

const smtp = net.createServer((socket) => {
    let buffer = '';
    let to = [];
    let inData = false;
    const reply = (line) => socket.write(line + '\r\n');
    socket.setEncoding('latin1');
    socket.on('error', () => {});
    socket.on('data', (chunk) => {
        buffer += chunk;
        for (;;) {
            const end = buffer.indexOf(inData ? '\r\n.\r\n' : '\r\n');
            if (end < 0) return;
            const part = buffer.slice(0, end);
            buffer = buffer.slice(end + (inData ? 5 : 2));
            if (inData) {
                inData = false;
                messages.push({ to, ...parse(part.replace(/^\.\./gm, '.')) });
                to = [];
                reply('250 OK');
            } else if (/^RCPT TO:/i.test(part)) {
                to.push(part.match(/<(.*?)>/)[1].toLowerCase());
                reply('250 OK');
            } else if (/^DATA/i.test(part)) {
                inData = true;
                reply('354 Go on');
            } else if (/^QUIT/i.test(part)) {
                socket.end('221 Bye\r\n');
            } else {
                reply('250 OK');
            }
        }
    });
    reply('220 mail-catcher');
});

const inbox = http.createServer((req, res) => {
    const to = new URL(req.url, 'http://localhost').searchParams.get('to')?.toLowerCase();
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify(messages.filter((m) => !to || m.to.includes(to))));
});

// Only reachable from this computer. "localhost" can mean either address, and not every computer has IPv6
for (const [server, port] of [[smtp, 2525], [inbox, 8025]]) {
    server.listen(port, '127.0.0.1');
    const handler = server.listeners(server === smtp ? 'connection' : 'request')[0];
    (server === smtp ? net.createServer(handler) : http.createServer(handler)).on('error', () => {}).listen(port, '::1');
}
