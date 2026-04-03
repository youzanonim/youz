const express = require('express');
const cors = require('cors');
const { WebSocketServer } = require('ws');
const http = require('http');
const crypto = require('crypto');

const app = express();
const server = http.createServer(app);
const wss = new WebSocketServer({ server });

// Middleware
app.use(cors());
app.use(express.json());

// Security - IP Rate Limiting
const rateLimiter = new Map();
const MAX_REQUESTS = 100;
const TIME_WINDOW = 60000; // 1 minute

function checkRateLimit(ip) {
    const now = Date.now();
    const userRequests = rateLimiter.get(ip) || [];
    
    // Filter requests within time window
    const recentRequests = userRequests.filter(time => now - time < TIME_WINDOW);
    
    if (recentRequests.length >= MAX_REQUESTS) {
        return false;
    }
    
    recentRequests.push(now);
    rateLimiter.set(ip, recentRequests);
    return true;
}

// Middleware untuk rate limiting
app.use((req, res, next) => {
    const ip = req.ip || req.connection.remoteAddress;
    
    if (!checkRateLimit(ip)) {
        return res.status(429).json({
            success: false,
            error: 'Rate limit exceeded'
        });
    }
    
    next();
});

// Security Log
function logSecurity(event, ip, details = {}) {
    console.log(`[SECURITY] ${new Date().toISOString()} | IP: ${ip} | Event: ${event}`, details);
    // In production: save to database or file
}

// User Database (In production, use proper database)
const users = new Map([
    ['ayouzz', {
        password: crypto.createHash('sha256').update('ayouzz').digest('hex'),
        role: 'admin',
        created: new Date().toISOString(),
        lastLogin: null
    }]
]);

// Bot instances storage
const botInstances = new Map();

// Active WebSocket connections
const wsConnections = new Set();

// WebSocket Handler
wss.on('connection', (ws, req) => {
    const ip = req.socket.remoteAddress;
    console.log(`[WS] New connection from ${ip}`);
    wsConnections.add(ws);
    
    ws.on('message', (message) => {
        try {
            const data = JSON.parse(message);
            handleWebSocketMessage(ws, data, ip);
        } catch (err) {
            console.error('[WS] Invalid message:', err);
        }
    });
    
    ws.on('close', () => {
        wsConnections.delete(ws);
        console.log(`[WS] Connection closed from ${ip}`);
    });
});

function handleWebSocketMessage(ws, data, ip) {
    const { type, payload } = data;
    
    switch (type) {
        case 'subscribe_logs':
            ws.subscribedToLogs = true;
            break;
        case 'subscribe_stats':
            ws.subscribedToStats = true;
            break;
        default:
            console.log('[WS] Unknown message type:', type);
    }
}

// Broadcast to all connected clients
function broadcast(type, data) {
    const message = JSON.stringify({ type, data });
    wsConnections.forEach(ws => {
        if (ws.readyState === ws.OPEN) {
            ws.send(message);
        }
    });
}

// ===== API ENDPOINTS =====

// Authentication
app.post('/api/auth/login', (req, res) => {
    const { username, password } = req.body;
    const ip = req.ip || req.connection.remoteAddress;
    
    const user = users.get(username);
    const hashedPassword = crypto.createHash('sha256').update(password).digest('hex');
    
    if (!user || user.password !== hashedPassword) {
        logSecurity('Failed login attempt', ip, { username });
        return res.status(401).json({
            success: false,
            error: 'Invalid credentials'
        });
    }
    
    // Update last login
    user.lastLogin = new Date().toISOString();
    users.set(username, user);
    
    // Generate session token
    const token = crypto.randomBytes(32).toString('hex');
    
    logSecurity('Successful login', ip, { username });
    
    res.json({
        success: true,
        token,
        user: {
            username,
            role: user.role
        }
    });
});

// User Management (Admin only)
app.post('/api/users/create', (req, res) => {
    const { username, password, role, adminToken } = req.body;
    const ip = req.ip || req.connection.remoteAddress;
    
    // Verify admin privileges (simplified - use proper JWT in production)
    // In production: verify JWT token
    
    if (users.has(username)) {
        return res.status(400).json({
            success: false,
            error: 'Username already exists'
        });
    }
    
    const hashedPassword = crypto.createHash('sha256').update(password).digest('hex');
    
    users.set(username, {
        password: hashedPassword,
        role: role || 'user',
        created: new Date().toISOString(),
        lastLogin: null
    });
    
    logSecurity('User created', ip, { username, role });
    
    res.json({
        success: true,
        message: 'User created successfully'
    });
});

app.get('/api/users/list', (req, res) => {
    // In production: verify admin JWT token
    
    const userList = Array.from(users.entries()).map(([username, data]) => ({
        username,
        role: data.role,
        created: data.created,
        lastLogin: data.lastLogin
    }));
    
    res.json({
        success: true,
        users: userList
    });
});

app.delete('/api/users/:username', (req, res) => {
    const { username } = req.params;
    const ip = req.ip || req.connection.remoteAddress;
    
    if (username === 'ayouzz') {
        return res.status(403).json({
            success: false,
            error: 'Cannot delete admin account'
        });
    }
    
    if (!users.has(username)) {
        return res.status(404).json({
            success: false,
            error: 'User not found'
        });
    }
    
    users.delete(username);
    logSecurity('User deleted', ip, { username });
    
    res.json({
        success: true,
        message: 'User deleted successfully'
    });
});

// Bot Management
app.post('/api/bot/start', (req, res) => {
    const { botName } = req.body;
    const ip = req.ip || req.connection.remoteAddress;
    
    // In production: actually start the bot process
    // spawn('node', ['bot.js'], { cwd: `/bots/${botName}` });
    
    broadcast('log', {
        level: 'info',
        message: `Starting bot: ${botName}`,
        timestamp: new Date().toISOString()
    });
    
    logSecurity('Bot started', ip, { botName });
    
    res.json({
        success: true,
        message: `Bot ${botName} started successfully`
    });
});

app.post('/api/bot/stop', (req, res) => {
    const { botName } = req.body;
    const ip = req.ip || req.connection.remoteAddress;
    
    // In production: stop the bot process
    
    broadcast('log', {
        level: 'warning',
        message: `Stopping bot: ${botName}`,
        timestamp: new Date().toISOString()
    });
    
    logSecurity('Bot stopped', ip, { botName });
    
    res.json({
        success: true,
        message: `Bot ${botName} stopped successfully`
    });
});

app.post('/api/bot/restart', (req, res) => {
    const { botName } = req.body;
    const ip = req.ip || req.connection.remoteAddress;
    
    broadcast('log', {
        level: 'info',
        message: `Restarting bot: ${botName}`,
        timestamp: new Date().toISOString()
    });
    
    logSecurity('Bot restarted', ip, { botName });
    
    res.json({
        success: true,
        message: `Bot ${botName} restarted successfully`
    });
});

app.get('/api/bot/list', (req, res) => {
    // In production: get actual bot list from file system or database
    
    const bots = [
        {
            name: 'Obsidian Bot',
            status: 'online',
            phone: '+62xxx',
            messages: 1234,
            uptime: '5d 12h',
            lastActive: new Date().toISOString()
        },
        {
            name: 'Backup Bot',
            status: 'offline',
            phone: '+62yyy',
            messages: 0,
            uptime: '0d 0h',
            lastActive: null
        }
    ];
    
    res.json({
        success: true,
        bots
    });
});

// QR Code / Pairing Code
app.post('/api/pairing/generate', (req, res) => {
    const { botName } = req.body;
    
    // Generate random pairing code
    const code = crypto.randomBytes(4).toString('hex').toUpperCase();
    const formattedCode = `${code.slice(0, 4)}-${code.slice(4, 8)}`;
    
    broadcast('log', {
        level: 'success',
        message: `Pairing code generated: ${formattedCode}`,
        timestamp: new Date().toISOString()
    });
    
    res.json({
        success: true,
        code: formattedCode
    });
});

app.get('/api/qr/:botName', (req, res) => {
    const { botName } = req.params;
    
    // In production: generate actual QR code from bot session
    // const qr = await generateQRCode(botName);
    
    res.json({
        success: true,
        qr: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
    });
});

// Statistics
app.get('/api/stats/overview', (req, res) => {
    // In production: get real stats from database
    
    const stats = {
        activeBots: Math.floor(Math.random() * 3) + 1,
        messagesToday: Math.floor(Math.random() * 1000) + 500,
        commandsProcessed: Math.floor(Math.random() * 500) + 200,
        uptime: '99.9%',
        totalMessages: Math.floor(Math.random() * 5000) + 2000,
        groupMessages: Math.floor(Math.random() * 3000) + 1000,
        privateMessages: Math.floor(Math.random() * 2000) + 1000,
        avgResponseTime: '0.5s'
    };
    
    res.json({
        success: true,
        stats
    });
});

app.get('/api/stats/:botName', (req, res) => {
    const { botName } = req.params;
    
    // Get specific bot stats
    const stats = {
        botName,
        messages24h: Math.floor(Math.random() * 500) + 100,
        commandsProcessed: Math.floor(Math.random() * 200) + 50,
        errors: Math.floor(Math.random() * 10),
        uptime: `${Math.floor(Math.random() * 30)}d ${Math.floor(Math.random() * 24)}h`
    };
    
    res.json({
        success: true,
        stats
    });
});

// Command Tester
app.post('/api/command/test', (req, res) => {
    const { command, botName } = req.body;
    const ip = req.ip || req.connection.remoteAddress;
    
    // In production: send command to actual bot
    
    broadcast('log', {
        level: 'info',
        message: `Command tested: ${command}`,
        timestamp: new Date().toISOString()
    });
    
    logSecurity('Command tested', ip, { command, botName });
    
    res.json({
        success: true,
        output: `Command "${command}" executed successfully`,
        response: '[Simulated bot response]'
    });
});

// Logs
app.get('/api/logs', (req, res) => {
    const { limit = 50, level } = req.query;
    
    // In production: fetch from log file or database
    const logs = [];
    const levels = ['info', 'success', 'warning', 'error'];
    const messages = [
        'Connection established',
        'Message received',
        'Command processed',
        'Session saved',
        'QR generated'
    ];
    
    for (let i = 0; i < limit; i++) {
        logs.push({
            timestamp: new Date(Date.now() - i * 60000).toISOString(),
            level: levels[Math.floor(Math.random() * levels.length)],
            message: messages[Math.floor(Math.random() * messages.length)]
        });
    }
    
    res.json({
        success: true,
        logs
    });
});

// Security logging endpoint
app.post('/api/security/log', (req, res) => {
    const { event } = req.body;
    const ip = req.ip || req.connection.remoteAddress;
    
    logSecurity(event, ip);
    
    res.json({ success: true });
});

// Health check
app.get('/api/health', (req, res) => {
    res.json({
        success: true,
        status: 'healthy',
        timestamp: new Date().toISOString(),
        uptime: process.uptime(),
        connections: wsConnections.size
    });
});

// Error handler
app.use((err, req, res, next) => {
    console.error('[ERROR]', err);
    res.status(500).json({
        success: false,
        error: 'Internal server error'
    });
});

// Start server
const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log(`
╔═══════════════════════════════════════╗
║   WhatsApp Bot Control Panel API      ║
║   Server running on port ${PORT}       ║
║   WebSocket enabled                    ║
╚═══════════════════════════════════════╝
    `);
});

// Broadcast stats every 5 seconds
setInterval(() => {
    broadcast('stats_update', {
        activeBots: Math.floor(Math.random() * 3) + 1,
        messagesToday: Math.floor(Math.random() * 1000) + 500,
        commandsProcessed: Math.floor(Math.random() * 500) + 200
    });
}, 5000);

// Simulate log streaming
setInterval(() => {
    const levels = ['info', 'success', 'warning', 'error'];
    const messages = [
        'Connection established',
        'Message received from user',
        'Command processed successfully',
        'Session saved',
        'QR code refreshed'
    ];
    
    broadcast('log', {
        level: levels[Math.floor(Math.random() * levels.length)],
        message: messages[Math.floor(Math.random() * messages.length)],
        timestamp: new Date().toISOString()
    });
}, 3000);

module.exports = app;
