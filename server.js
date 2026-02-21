// =====================================
// ADVANCED CANTEEN KIOSK BACKEND
// WebSocket Version (Native) - zklib-js
// =====================================
require("dotenv").config();
const ZKLib = require("zklib-js");
const sql = require("mssql");
const express = require("express");
const http = require("http");
const WebSocket = require("ws");
const cors = require("cors");

const app = express();
app.use(cors());
app.use(express.json());

const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

// =====================================
// CONFIGURATION
// =====================================
const dbConfig = {
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_DATABASE,
  server: process.env.DB_SERVER,
  options: {
    encrypt: String(process.env.DB_ENCRYPT).toLowerCase() === "true",
    trustServerCertificate: String(process.env.DB_TRUST_CERT).toLowerCase() === "true",
    enableArithAbort: true,
    requestTimeout: Number(process.env.DB_REQUEST_TIMEOUT || 30000),
  },
  pool: {
    max: 10,
    min: 0,
    idleTimeoutMillis: 30000,
  },
};

const DEVICE_CONFIG = {
  ip: process.env.DEVICE_IP,
  port: Number(process.env.DEVICE_PORT || 4370),
  timeout: Number(process.env.DEVICE_TIMEOUT || 10000),
  inport: Number(process.env.DEVICE_INPORT || 4000),
};

const VALID_MEALS = ['Breakfast', 'Lunch', 'Dinner', 'Morning Snack'];

// =====================================
// STATE MANAGEMENT
// =====================================
let pool = null;
let currentManualMeal = null;
let zkDevice = null;
let isDeviceConnected = false;
let isConnecting = false; // Prevents race conditions during connect
const activeScans = new Map();
const employeeCache = new Map();
const clients = new Set();

// =====================================
// WEBSOCKET BROADCAST
// =====================================
function broadcast(message) {
    const data = JSON.stringify(message);
    const deadClients = [];

    clients.forEach(client => {
        if (client.readyState === WebSocket.OPEN) {
            try {
                client.send(data);
            } catch (error) {
                console.error('Error sending to client:', error);
                deadClients.push(client);
            }
        } else {
            deadClients.push(client);
        }
    });

    deadClients.forEach(client => clients.delete(client));

    if (deadClients.length > 0) {
        console.log(`🧹 Cleaned up ${deadClients.length} dead connections (${clients.size} remaining)`);
    }
}

// =====================================
// DATABASE CONNECTION
// =====================================
async function getPool() {
    try {
        if (pool && pool.connected) return pool;

        if (pool) await pool.close().catch(() => {});
        pool = await new sql.ConnectionPool(dbConfig).connect();
        console.log("✅ SQL Connected successfully");

        pool.on('error', async (err) => {
            console.error('💥 Database pool error:', err);
            pool = null;
        });

        return pool;
    } catch (error) {
        console.error("❌ Database connection failed:", error.message);
        pool = null;
        throw error;
    }
}

// =====================================
// EMPLOYEE NAME CACHE
// =====================================
async function getEmployeeName(db, empCode) {
    try {
        if (employeeCache.has(empCode)) return employeeCache.get(empCode);

        const result = await db.request()
            .input("code", sql.NVarChar, empCode)
            .query("SELECT OtherName FROM Employee_Details WHERE Emp_Code=@code");

        const name = result.recordset[0]?.OtherName || "Employee";

        employeeCache.set(empCode, name);
        setTimeout(() => employeeCache.delete(empCode), 86400000);

        return name;
    } catch (error) {
        console.error('Error fetching employee name:', error);
        return "Employee";
    }
}

// =====================================
// MEAL SESSION MANAGEMENT
// =====================================
// =====================================
// MEAL SESSION MANAGEMENT - FIXED VERSION
// =====================================
async function getActiveMealName(db) {
    try {
        // 1. Manual override has highest priority
        if (currentManualMeal) {
            console.log('📋 Manual override active:', currentManualMeal);
            return currentManualMeal;
        }

        // 2. Get current time as clean string from SQL Server
        const timeCheck = await db.request()
            .query(`
                SELECT CONVERT(varchar(8), GETDATE(), 108) AS CurrentTimeStr
            `);

        const nowTimeStr = timeCheck.recordset[0]?.CurrentTimeStr;

        if (!nowTimeStr) {
            console.warn("Could not get current time from SQL");
            return null;
        }

        console.log(`[Meal check] Current SQL time (HH:mm:ss): ${nowTimeStr}`);

        // 3. Compare entirely in SQL – pass string and cast inside query
        const res = await db.request()
            .input('nowStr', sql.VarChar(8), nowTimeStr)
            .query(`
                SELECT TOP 1 MealName 
                FROM Meal_Sessions 
                WHERE CAST(@nowStr AS TIME) >= StartTime 
                  AND CAST(@nowStr AS TIME) < DATEADD(SECOND, 1, EndTime)
                ORDER BY StartTime DESC
            `);

        const mealName = res.recordset.length > 0 ? res.recordset[0].MealName : null;

        console.log(`[Meal check] Detected meal: ${mealName || 'NONE'}`);

        return mealName;

    } catch (error) {
        console.error('Error determining active meal:', error.message);
        return null;
    }
}
// =====================================
// DEVICE CONNECTION MANAGEMENT
// =====================================
async function connectDevice() {
    if (isConnecting) {
        console.log('⏳ Connection already in progress, skipping');
        return false;
    }

    isConnecting = true;

    try {
        if (zkDevice) {
            try {
                await zkDevice.disconnect();
                console.log('Previous device disconnected');
            } catch (e) {
                console.log('Previous device cleanup failed:', e?.message || e);
            }
            zkDevice = null;
        }

        console.log('🔌 Connecting to fingerprint device...');
        zkDevice = new ZKLib(
            DEVICE_CONFIG.ip,
            DEVICE_CONFIG.port,
            DEVICE_CONFIG.timeout,
            DEVICE_CONFIG.inport
        );

        await zkDevice.createSocket();
        console.log('createSocket() succeeded');

        await new Promise(r => setTimeout(r, 800));

        await zkDevice.enableDevice();
        console.log('enableDevice() succeeded');

        try {
            const info = await zkDevice.getInfo();
            console.log('Device info:', info);
        } catch (e) {
            console.warn('getInfo failed (non-fatal):', e?.message || e);
        }

        if (zkDevice.socket) {
            zkDevice.socket.on('error', (error) => {
                console.error('🔴 Device socket error:', error.message);
                isDeviceConnected = false;
                zkDevice = null;
            });

            zkDevice.socket.on('close', () => {
                console.log('🔴 Device socket closed');
                isDeviceConnected = false;
                zkDevice = null;
            });
        }

        zkDevice.getRealTimeLogs((data) => {
            console.log('← Real-time data received:', JSON.stringify(data, null, 2));
            try {
                if (data?.userId) {
                    console.log('👆 Fingerprint detected:', data.userId);
                    handlePunch(data.userId).catch(err => {
                        console.error('Error handling punch:', err.message);
                    });
                }
            } catch (err) {
                console.error('Real-time callback error:', err);
            }
        });
        console.log('Real-time logs listener registered');

        isDeviceConnected = true;
        console.log('✅ Device connected successfully');
        return true;

    } catch (error) {
        console.error('❌ Device connection failed:', error.message || error);
        isDeviceConnected = false;

        if (zkDevice) {
            try { await zkDevice.disconnect().catch(() => {}); } catch {}
            zkDevice = null;
        }
        return false;

    } finally {
        isConnecting = false;
    }
}

async function disconnectDevice() {
    try {
        if (zkDevice) {
            await zkDevice.disconnect();
            console.log('🔌 Device disconnected successfully');
        }
    } catch (error) {
        console.error('Error during device disconnect:', error.message || error);
    } finally {
        zkDevice = null;
        isDeviceConnected = false;
    }
}

// =====================================
// KIOSK STATE REFRESH - IMPROVED VERSION
// =====================================
async function refreshKioskState() {
    try {
        const db = await getPool();
        const activeMeal = await getActiveMealName(db);

        console.log(`[Refresh] Active meal: ${activeMeal || 'NONE'}, Device connected: ${isDeviceConnected}`);

        const shouldBeConnected = !!activeMeal;

        if (shouldBeConnected && !isDeviceConnected) {
            console.log(`🚀 Session [${activeMeal}] active → connecting device`);
            const connected = await connectDevice();
            if (!connected) {
                console.warn('Device connection failed – will retry next cycle');
            }
        } 
        else if (!shouldBeConnected && isDeviceConnected) {
            console.log(`🛑 No active session → disconnecting device`);
            await disconnectDevice();
        }
        else if (shouldBeConnected && isDeviceConnected) {
            console.log('Device already connected – no action needed');
        }
        else {
            console.log('Device already disconnected – no action needed');
        }

        // Always broadcast current real state
        broadcast({
            type: "device-status",
            connected: isDeviceConnected
        });

        // Summary only when session is active
        if (activeMeal) {
            const summary = await db.request()
                .input("meal", sql.NVarChar, activeMeal)
                .query(`
                    SELECT MealName, COUNT(*) AS Count 
                    FROM Meal_Logs 
                    WHERE CAST(PunchTime AS DATE) = CAST(GETDATE() AS DATE) 
                    AND MealName = @meal 
                    GROUP BY MealName
                `);

            broadcast({
                type: "update-summary",
                data: summary.recordset
            });
        } else {
            broadcast({
                type: "update-summary",
                data: []
            });
        }

    } catch (error) {
        console.error("⚠️ State refresh error:", error.message);
        if (error.message?.includes('pool') || error.message?.includes('connection')) {
            pool = null;
        }
    }
}

setInterval(refreshKioskState, 15000);

// Heartbeat to clean dead connections
setInterval(() => {
    const deadClients = [];
    clients.forEach(client => {
        if (client.readyState !== WebSocket.OPEN) {
            deadClients.push(client);
        } else {
            try { client.ping(); } catch { deadClients.push(client); }
        }
    });

    deadClients.forEach(client => {
        client.terminate();
        clients.delete(client);
    });

    if (deadClients.length > 0) {
        console.log(`🧹 Heartbeat cleanup: removed ${deadClients.length} dead connections (${clients.size} active)`);
    }
}, 30000);

// =====================================
// PUNCH HANDLER
// =====================================
async function handlePunch(empCode) {
    const now = Date.now();

    if (activeScans.has(empCode)) {
        const lastScan = activeScans.get(empCode);
        if (now - lastScan < 3000) {
            console.log(`⏭️  Duplicate scan ignored for ${empCode}`);
            return;
        }
    }

    activeScans.set(empCode, now);

    try {
        const db = await getPool();
        const activeMeal = await getActiveMealName(db);

        if (!activeMeal) {
            console.log('❌ No active session');
            broadcast({ type: "punch-error", message: "NO ACTIVE SESSION" });
            return;
        }

        const formattedCode = empCode.toString().padStart(6, "0");
        console.log(`🔍 Looking up employee: ${formattedCode}`);

        const employeeName = await getEmployeeName(db, formattedCode);

        if (employeeName === "Employee") {
            console.log('❌ Employee not found');
            broadcast({ type: "punch-error", message: "USER NOT FOUND" });
            return;
        }

        const existing = await db.request()
            .input("code", sql.NVarChar, formattedCode)
            .input("meal", sql.NVarChar, activeMeal)
            .query(`
                SELECT COUNT(*) as Count 
                FROM Meal_Logs 
                WHERE Emp_Code = @code 
                AND MealName = @meal 
                AND CAST(PunchTime AS DATE) = CAST(GETDATE() AS DATE)
            `);

        if (existing.recordset[0].Count > 0) {
            console.log('⚠️  Already logged today');
            broadcast({ type: "punch-error", message: "ALREADY LOGGED TODAY" });
            return;
        }

        await db.request()
            .input("code", sql.NVarChar, formattedCode)
            .input("meal", sql.NVarChar, activeMeal)
            .query("INSERT INTO Meal_Logs (Emp_Code, MealName) VALUES (@code, @meal)");

        console.log(`✅ Meal confirmed for ${employeeName}`);

        broadcast({
            type: "meal-confirmed",
            empCode: formattedCode,
            empName: employeeName,
            mealName: activeMeal
        });

        await refreshKioskState();

    } catch (error) {
        console.error('💥 Punch handler error:', error);
        broadcast({ type: "punch-error", message: "SYSTEM ERROR" });
    } finally {
        setTimeout(() => {
            const cutoff = Date.now() - 5000;
            for (const [key, time] of activeScans.entries()) {
                if (time < cutoff) activeScans.delete(key);
            }
        }, 5000);
    }
}

// =====================================
// WEBSOCKET CONNECTION HANDLER
// =====================================
wss.on('connection', async (ws) => {
    console.log(`🔗 Client connected (${clients.size + 1} total)`);
    clients.add(ws);

    await refreshKioskState();

    ws.on('message', async (message) => {
        try {
            const data = JSON.parse(message.toString());

            switch (data.type) {
                case 'ping':
                    break;

                case 'start-manual-meal':
                    if (VALID_MEALS.includes(data.meal)) {
                        console.log(`🎯 Manual meal started: ${data.meal}`);
                        currentManualMeal = data.meal;
                        await refreshKioskState();
                    }
                    break;

                case 'stop-manual-meal':
                    console.log('🛑 Manual meal override stopped');
                    currentManualMeal = null;
                    await refreshKioskState();           // Force immediate re-check
                    break;

                case 'add-visitor-count':
                    if (VALID_MEALS.includes(data.meal)) {
                        const db = await getPool();
                        await db.request()
                            .input("meal", sql.NVarChar, data.meal)
                            .query("INSERT INTO Meal_Logs (Emp_Code, MealName) VALUES ('VISITOR', @meal)");
                        console.log(`👥 Visitor added to ${data.meal}`);
                        await refreshKioskState();
                    }
                    break;

                case 'get-state':
                    await refreshKioskState();
                    break;
            }
        } catch (error) {
            console.error('Error processing message:', error);
        }
    });

    ws.on('close', () => {
        clients.delete(ws);
        console.log(`🔌 Client disconnected (${clients.size} remaining)`);
    });

    ws.on('error', (error) => {
        console.error('WebSocket client error:', error);
    });
});

// =====================================
// REST API ENDPOINTS
// =====================================
app.get('/api/status', async (req, res) => {
    try {
        const db = await getPool();
        const activeMeal = await getActiveMealName(db);

        res.json({
            status: 'online',
            deviceConnected: isDeviceConnected,
            activeMeal: activeMeal,
            connectedClients: clients.size,
            timestamp: new Date().toISOString()
        });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

app.get('/api/summary', async (req, res) => {
    try {
        const db = await getPool();
        const result = await db.request().query(`
            SELECT MealName, COUNT(*) AS Count 
            FROM Meal_Logs 
            WHERE CAST(PunchTime AS DATE) = CAST(GETDATE() AS DATE)
            GROUP BY MealName
        `);

        res.json(result.recordset);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// =====================================
// GRACEFUL SHUTDOWN
// =====================================
async function shutdown() {
    console.log('🛑 Shutting down gracefully...');

    try { await disconnectDevice(); } catch (e) {}

    clients.forEach(client => {
        try { client.close(); } catch {}
    });

    if (pool) {
        try { await pool.close(); } catch {}
    }

    server.close(() => {
        console.log('👋 Server closed');
        process.exit(0);
    });

    setTimeout(() => {
        console.log('⚠️  Forcing exit...');
        process.exit(1);
    }, 5000);
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

process.on('unhandledRejection', (reason) => {
    console.error('💥 Unhandled Promise Rejection:', reason);
});

process.on('uncaughtException', (error) => {
    console.error('💥 Uncaught Exception:', error);
    shutdown();
});

// =====================================
// SERVER START
// =====================================
const PORT = process.env.PORT || 3001;

server.listen(PORT, '0.0.0.0', async () => {
    console.log('');
    console.log('═══════════════════════════════════════════');
    console.log('🚀 CANTEEN KIOSK BACKEND - WEBSOCKET VERSION');
    console.log('═══════════════════════════════════════════');
    console.log(`📡 Server running on port ${PORT} (all interfaces)`);
    console.log(`🌐 WebSocket ready at ws://localhost:${PORT}`);
    console.log('═══════════════════════════════════════════');
    console.log('');

    try {
        await refreshKioskState();
        console.log('✅ Initial state loaded successfully');
    } catch (error) {
        console.error('❌ Initial state load failed:', error.message);
        console.log('⚠️  Server will continue running, but some features may not work');
    }
});