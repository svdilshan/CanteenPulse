USE [Time_Attendance];
GO

IF OBJECT_ID('dbo.Meal_Logs', 'U') IS NOT NULL DROP TABLE dbo.Meal_Logs;
IF OBJECT_ID('dbo.Meal_Sessions', 'U') IS NOT NULL DROP TABLE dbo.Meal_Sessions;
GO

CREATE TABLE Meal_Sessions (
    ID INT IDENTITY(1,1) PRIMARY KEY,
    MealName NVARCHAR(50) NOT NULL,
    StartTime TIME NOT NULL,
    EndTime TIME NOT NULL
);
GO

INSERT INTO Meal_Sessions (MealName, StartTime, EndTime)
VALUES 
    ('Breakfast', '07:00', '09:00'),
    ('Lunch',     '11:30', '14:30'),
    ('Dinner',    '18:30', '21:00'),
    ('Morning Snack', '09:30', '10:30'); -- optional
GO

CREATE TABLE Meal_Logs (
    LogID INT IDENTITY(1,1) PRIMARY KEY,
    Emp_Code NVARCHAR(50) NOT NULL,
    MealName NVARCHAR(50) NOT NULL,
    PunchTime DATETIME NOT NULL DEFAULT GETDATE(),
    MealDate AS CAST(PunchTime AS DATE)
);
GO

-- Fast lookup for “already logged today”
CREATE INDEX IX_MealLogs_EmpMealDate
ON Meal_Logs (Emp_Code, MealName, MealDate);
GO

-- Optional: for summary query
CREATE INDEX IX_MealLogs_MealDate
ON Meal_Logs (MealDate, MealName);
GO