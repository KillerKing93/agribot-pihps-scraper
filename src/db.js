const sqlite3 = require('sqlite3').verbose();
const path = require('path');

const dbPath = path.resolve(__dirname, '../pihps_data.sqlite');
const db = new sqlite3.Database(dbPath);

db.serialize(() => {
    db.run(`
        CREATE TABLE IF NOT EXISTS price_history (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            commodity_name TEXT NOT NULL,
            price REAL NOT NULL,
            recorded_date DATE NOT NULL,
            source TEXT DEFAULT 'badanpangan.go.id',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )
    `);
    
    // Create an index to avoid duplicate scraping for the same day
    db.run(`
        CREATE UNIQUE INDEX IF NOT EXISTS idx_commodity_date 
        ON price_history(commodity_name, recorded_date)
    `);
});

module.exports = db;
