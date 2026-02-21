# 🍽️ CanteenPulse
*Real-Time Fingerprint Meal Management System*

![Node.js](https://img.shields.io/badge/Node.js-18+-green) ![React](https://img.shields.io/badge/React-18+-blue) ![SQL Server](https://img.shields.io/badge/MS_SQL_Server-Latest-red) ![License](https://img.shields.io/badge/License-MIT-yellow)

## 📖 Overview

**CanteenPulse** is a real-time meal tracking system that seamlessly integrates a ZKTeco fingerprint device, a Node.js backend (WebSocket + Express), an MS SQL Server database, and a React/Next.js Kiosk UI. 

Designed for busy corporate environments, it automatically detects active meal sessions, captures fingerprint punches, logs them securely in the database, and updates kiosk displays instantly.

## 📑 Table of Contents
- [System Architecture](#-system-architecture)
- [Features](#-features)
- [System Requirements](#️-system-requirements)
- [Database Setup](#-database-setup)
- [Backend Setup](#-backend-setup)
- [Frontend Setup](#-frontend-setup)
- [How It Works](#-how-it-works)
- [WebSocket Protocol](#-websocket-protocol)
- [REST API](#-rest-api)
- [Security Notes](#-security-notes)
- [Production Deployment](#-production-deployment)
- [Troubleshooting](#-troubleshooting)
- [Future Improvements](#-future-improvements)

---

## 🏗️ System Architecture

```text
Fingerprint Device (ZKTeco)
           ↓
Node.js Backend (zklib-js)
           ↓
MS SQL Server (Meal_Logs)
           ↓
WebSocket Broadcast
           ↓
Kiosk Display (React / Next.js)



🚀 Features
✅ Real-time fingerprint punch capture

✅ Auto meal detection based on time

✅ Manual meal override (Admin panel)

✅ Prevent duplicate scans

✅ Live meal count updates

✅ Visitor entry support

✅ WebSocket multi-client support

✅ Graceful shutdown & reconnect logic

⚙️ System Requirements
Backend
Node.js: v18 or higher

Database: MS SQL Server

Hardware: ZKTeco fingerprint device (LAN accessible)

Frontend
Framework: Next.js / React 18+

🗄️ Database Setup
1️⃣ Create Database
SQL
CREATE DATABASE Time_Attendance;
GO
2️⃣ Run Database Script
Run the following SQL script to set up the necessary tables and seed the initial meal sessions:

SQL
USE [Time_Attendance];
GO

CREATE TABLE Meal_Sessions (
    ID INT IDENTITY(1,1) PRIMARY KEY,
    MealName NVARCHAR(50) NOT NULL,
    StartTime TIME NOT NULL,
    EndTime TIME NOT NULL
);

INSERT INTO Meal_Sessions (MealName, StartTime, EndTime)
VALUES 
    ('Breakfast', '07:00', '09:00'),
    ('Lunch', '11:30', '14:30'),
    ('Dinner', '18:30', '21:00');

CREATE TABLE Meal_Logs (
    LogID INT IDENTITY(1,1) PRIMARY KEY,
    Emp_Code NVARCHAR(50) NOT NULL,
    MealName NVARCHAR(50) NOT NULL,
    PunchTime DATETIME NOT NULL DEFAULT GETDATE(),
    MealDate AS CAST(PunchTime AS DATE)
);

CREATE INDEX IX_MealLogs_EmpMealDate
ON Meal_Logs (Emp_Code, MealName, MealDate);
🖥️ Backend Setup
1️⃣ Install Dependencies
Navigate to your backend directory and run:

Bash
npm install express ws mssql zklib-js cors dotenv
2️⃣ Configure Environment
Create a .env file in the root of your backend directory:

Code snippet
PORT=3001

DB_USER=sa
DB_PASSWORD=YOUR_PASSWORD
DB_DATABASE=Time_Attendance
DB_SERVER=YOUR_SQL_SERVER

DEVICE_IP=192.168.1.48
DEVICE_PORT=4370
DEVICE_TIMEOUT=10000
DEVICE_INPORT=4000
⚠️ Security Warning: Never commit your .env file to GitHub. Ensure it is added to your .gitignore.

3️⃣ Start Backend
Bash
node server.js
The server will run on:

HTTP: http://localhost:3001

WebSocket: ws://localhost:3001

🖥️ Frontend Setup
1️⃣ Configure WebSocket URL
Inside your frontend directory, set up your environment variables (e.g., .env.local):

Code snippet
NEXT_PUBLIC_SOCKET_URL=ws://localhost:3001
2️⃣ Run Frontend
Bash
npm install
npm run dev
Open http://localhost:3000 to view the Kiosk UI.

🔄 How It Works
🔹 Automatic Meal Detection
The backend checks the Meal_Sessions table every 15 seconds.

If the current time is within a meal range:

The fingerprint device connects.

Scanning is enabled.

The summary starts counting.

If there is no active meal:

The device disconnects.

The kiosk displays "No Active Session".

🔹 Fingerprint Punch Flow
Employee scans finger.

Device sends the user ID to the backend.

Backend formats the employee code and checks:

Is the meal active?

Has the employee already logged a meal today?

If valid, inserts the record into Meal_Logs.

Broadcasts the update via WebSocket.

The Kiosk UI updates instantly.

🔹 Duplicate Scan Protection
If the same employee scans within 3 seconds, the scan is safely ignored to prevent spamming the database.

🔹 Admin Panel Features
The admin can manually override the automatic time detection to:

Start a manual meal session.

Stop a manual override.

Add visitor counts.

🌐 WebSocket Protocol
Server → Client Communications

Device Status

JSON
{
  "type": "device-status",
  "connected": true
}
Meal Confirmed

JSON
{
  "type": "meal-confirmed",
  "empCode": "000123",
  "empName": "John Doe",
  "mealName": "Lunch"
}
Punch Error

JSON
{
  "type": "punch-error",
  "message": "ALREADY LOGGED TODAY"
}
📊 REST API
GET /api/status: Returns server status, device connection state, active meal, and connected clients.

GET /api/summary: Returns today’s meal count summary.

🛡️ Security Notes
Never expose SQL credentials: Always use environment variables.

Backend Isolation: Do not expose the backend directly to the public internet.

Firewall: Ensure the fingerprint device port (4370) is properly secured behind a firewall.

Proxy: Consider using a reverse proxy like Nginx for production environments.

🏭 Production Deployment
For an internal company system, deploying on a Windows Server or Linux environment is recommended.

Run the backend using PM2 to ensure it stays alive:

Bash
npm install -g pm2
pm2 start server.js --name canteen-kiosk
🔧 Troubleshooting
Device Not Connecting:

Check the IP address in your .env.

Ensure port 4370 is open.

Verify the device is on the same LAN as the server.

Employee Not Found:

Verify the Emp_Code format.

Ensure any zero-padding matches the exact format in the DB.

WebSocket Not Connecting:

Check that the backend is actively running.

Verify firewall rules aren't blocking port 3001.

Double-check the NEXT_PUBLIC_SOCKET_URL in the frontend config.

📌 Future Improvements
[ ] Separate Visitor table

[ ] Authentication for the admin panel

[ ] HTTPS support for internal web traffic

[ ] Role-based access control (RBAC)

[ ] Daily reports export (CSV/Excel)

[ ] Docker container support

📜 License
This project is licensed under the MIT License.

👨‍💻 Developed By
Sachith Vidura Bischoff Gamma Lanka