const ZKLib = require("node-zklib");
const sql = require("mssql");
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const cors = require("cors");

const app = express();
app.use(cors());
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" }, transports: ["websocket"] });

const dbConfig = {
    user: "sa",
    password: "S@manala",
    database: "Time_Attendance",
    server: "ranmanika", 
    options: { encrypt: false, trustServerCertificate: true }
};

let pool = null;
let currentManualMeal = null; 
let zkDevice = null;
let isDeviceConnected = false;
const activeScans = new Set();

async function getPool() {
    if (pool) return pool;
    pool = await new sql.ConnectionPool(dbConfig).connect();
    console.log("🗄️ SQL Connected");
    return pool;
}

// FETCH ACTIVE SESSION FROM DB - Fixed to detect Morning Snack
async function getActiveMealName(db) {
    if (currentManualMeal) return currentManualMeal;
    const res = await db.request().query(`
        SELECT TOP 1 MealName FROM Meal_Sessions 
        WHERE CAST(GETDATE() AS TIME) BETWEEN StartTime AND EndTime
    `);
    return res.recordset.length > 0 ? res.recordset[0].MealName : null;
}

// DYNAMIC DEVICE MANAGER - Reconnects for any session found in DB
async function manageDeviceConnection() {
    try {
        const db = await getPool();
        const activeMeal = await getActiveMealName(db);

        if (activeMeal && !isDeviceConnected) {
            console.log(`🚀 Session [${activeMeal}] detected. Connecting ZK...`);
            zkDevice = new ZKLib("192.168.1.48", 4370, 10000, 4000);
            await zkDevice.createSocket();
            zkDevice.getRealTimeLogs(data => { if (data?.userId) handlePunch(data.userId); });
            isDeviceConnected = true;
            io.emit("device-status", { connected: true });
        } 
        else if (!activeMeal && isDeviceConnected) {
            console.log("💤 No active session. Disconnecting ZK...");
            if (zkDevice) await zkDevice.disconnect();
            isDeviceConnected = false;
            io.emit("device-status", { connected: false });
        }
    } catch (err) { console.error("⚠️ Device Manager:", err.message); }
}

setInterval(manageDeviceConnection, 30000);

async function handlePunch(empCode) {
    if (!empCode || activeScans.has(empCode)) return;
    activeScans.add(empCode);

    try {
        const db = await getPool();
        const activeMeal = await getActiveMealName(db);
        if (!activeMeal) return io.emit("punch-error", { message: "SESSION ENDED" });

        const formattedCode = empCode.toString().padStart(6, "0");
        // Using OtherName from Employee_Details table
        const emp = await db.request().input("code", sql.NVarChar, formattedCode)
            .query("SELECT OtherName FROM Employee_Details WHERE Emp_Code=@code");

        if (!emp.recordset.length) return io.emit("punch-error", { message: "USER NOT FOUND" });

        const displayName = emp.recordset[0].OtherName || "Employee";
        await db.request().input("code", sql.NVarChar, formattedCode).input("meal", sql.NVarChar, activeMeal)
            .query("INSERT INTO Meal_Logs (Emp_Code, MealName) VALUES (@code, @meal)");

        io.emit("meal-confirmed", { empCode: formattedCode, empName: displayName, mealName: activeMeal });

        const summary = await db.request().input("meal", sql.NVarChar, activeMeal).query(`
            SELECT MealName, COUNT(*) AS Count FROM Meal_Logs 
            WHERE CAST(PunchTime AS DATE) = CAST(GETDATE() AS DATE) AND MealName = @meal GROUP BY MealName
        `);
        io.emit("update-summary", summary.recordset);
    } catch (err) { io.emit("punch-error", { message: "SYSTEM ERROR" }); }
    finally { setTimeout(() => activeScans.delete(empCode), 3000); }
}

io.on("connection", async (socket) => {
    const db = await getPool();
    await manageDeviceConnection();
    socket.on("start-manual-meal", async (m) => { currentManualMeal = m; await manageDeviceConnection(); });
    socket.on("stop-manual-meal", async () => { currentManualMeal = null; await manageDeviceConnection(); });
    socket.on("add-visitor-count", async (meal) => {
        const db = await getPool();
        await db.request().input("meal", sql.NVarChar, meal).query("INSERT INTO Meal_Logs (Emp_Code, MealName) VALUES ('GUEST', @meal)");
        await broadcastActiveTotals(db);
        io.emit("meal-confirmed", { empCode: "GUEST", empName: "VISITOR/GUEST", mealName: meal });
    });
});

server.listen(3001, () => console.log("🚀 Backend on 3001"));