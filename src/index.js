const express = require('express');
const cors = require('cors');
const db = require('./db');
const { scrapeDate, scrapeRange } = require('./scraper');

const app = express();
app.use(express.json());
app.use(cors());

const PORT = process.env.PORT || 3004;

// 1. Trigger scraping for a specific date or today
app.post('/api/scrape', async (req, res) => {
    const { date } = req.body; // e.g. "2023-10-01"
    try {
        const prices = await scrapeDate(date);
        res.json({ success: true, count: prices.length, date: date || "today" });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// 2. Trigger scraping for a range of dates (for historical 5 years data)
app.post('/api/scrape-range', async (req, res) => {
    const { startDate, endDate } = req.body;
    if (!startDate || !endDate) {
        return res.status(400).json({ success: false, error: "startDate and endDate are required" });
    }
    
    // Fire and forget, run in background
    res.status(202).json({ success: true, message: `Scraping started in background for range ${startDate} to ${endDate}` });
    
    scrapeRange(startDate, endDate)
        .then(results => console.log('Range scrape complete:', results))
        .catch(err => console.error('Range scrape failed:', err));
});

// 3. Get prices — single date or latest
app.get('/api/prices/latest', (req, res) => {
    const { commodity, date } = req.query;

    let query = `SELECT * FROM price_history`;
    const params = [];
    const where = [];

    if (commodity) { where.push(`commodity_name LIKE ?`); params.push(`%${commodity}%`); }
    if (date)      { where.push(`recorded_date = ?`);     params.push(date); }

    if (where.length) query += ` WHERE ` + where.join(' AND ');
    query += date ? ` ORDER BY commodity_name` : ` ORDER BY recorded_date DESC LIMIT 100`;

    db.all(query, params, (err, rows) => {
        if (err) return res.status(500).json({ success: false, error: err.message });
        res.json({ success: true, data: rows });
    });
});

// 4. Get prices for a date RANGE — for trend analysis
app.get('/api/prices/range', (req, res) => {
    const { commodity, start_date, end_date } = req.query;
    if (!start_date || !end_date) {
        return res.status(400).json({ success: false, error: 'start_date and end_date required (YYYY-MM-DD)' });
    }

    let query = `SELECT commodity_name, price, recorded_date FROM price_history WHERE recorded_date BETWEEN ? AND ?`;
    const params = [start_date, end_date];

    if (commodity) { query += ` AND commodity_name LIKE ?`; params.push(`%${commodity}%`); }
    query += ` ORDER BY recorded_date ASC, commodity_name`;

    db.all(query, params, (err, rows) => {
        if (err) return res.status(500).json({ success: false, error: err.message });
        res.json({ success: true, data: rows, count: rows.length, range: { start_date, end_date } });
    });
});

// 4. GET /api/commodities — daftar komoditas unik (base names, deduplikasi varian)
app.get('/api/commodities', (req, res) => {
    db.all(
        `SELECT DISTINCT commodity_name FROM price_history ORDER BY commodity_name`,
        [],
        (err, rows) => {
            if (err) return res.status(500).json({ success: false, error: err.message });

            const allNames = rows.map(r => String(r.commodity_name).trim());

            // Deduplikasi: ambil "nama induk" saja, sama seperti AgriHub production.
            // Contoh: "Beras", "Beras Kualitas Bawah I" → cukup tampilkan "Beras"
            const baseNames = [...new Set(
                allNames.map(name => {
                    const base = allNames.find(candidate =>
                        candidate !== name &&
                        candidate.length < name.length &&
                        name.toLowerCase().startsWith(candidate.toLowerCase())
                    );
                    return base || name;
                })
            )].sort();

            res.json({ success: true, total: baseNames.length, data: baseNames });
        }
    );
});

// Sinonim umum yang dipakai user → kata kunci PIHPS resmi
const SYNONYMS = {
    'premium':  'super',
    'bagus':    'super',
    'terbaik':  'super',
    'murah':    'bawah',
    'curah':    'bawah',
    'ekonomis': 'bawah',
    'sedang':   'medium',
    'menengah': 'medium',
    'segar':    'segar',
    'ayam kampung': 'ayam ras',
    'cabe':     'cabai',
    'lombok':   'cabai',
    'rica':     'cabai',
    'brambang': 'bawang merah',
    'teri':     'bawang putih',
    'sapi lokal':'daging sapi',
    'minyak':   'minyak goreng',
    'gula':     'gula pasir',
    'telor':    'telur ayam',
};

// 5. GET /api/commodities/search?q=bawang — close/fuzzy search + sinonim
app.get('/api/commodities/search', (req, res) => {
    const raw = (req.query.q || '').toString().trim().toLowerCase();
    if (!raw) return res.json({ success: true, data: [] });

    // Ekspansi sinonim: ganti kata user dengan istilah PIHPS yang setara
    let q = raw;
    for (const [alias, canonical] of Object.entries(SYNONYMS)) {
        if (raw.includes(alias)) {
            q = raw.replace(alias, canonical);
            break;
        }
    }

    db.all(
        `SELECT DISTINCT commodity_name FROM price_history ORDER BY commodity_name`,
        [],
        (err, rows) => {
            if (err) return res.status(500).json({ success: false, error: err.message });

            function levenshtein(a, b) {
                const m = a.length, n = b.length;
                const dp = Array.from({ length: m + 1 }, (_, i) =>
                    Array.from({ length: n + 1 }, (_, j) => i === 0 ? j : j === 0 ? i : 0)
                );
                for (let i = 1; i <= m; i++)
                    for (let j = 1; j <= n; j++)
                        dp[i][j] = a[i-1] === b[j-1]
                            ? dp[i-1][j-1]
                            : 1 + Math.min(dp[i-1][j], dp[i][j-1], dp[i-1][j-1]);
                return dp[m][n];
            }

            const allNames = rows.map(r => String(r.commodity_name).trim());

            // Score tiap nama dengan query asli DAN query hasil ekspansi sinonim
            const scored = allNames.map(name => {
                const lower = name.toLowerCase();

                // Cek dengan query hasil sinonim (q) dan query asli (raw) — ambil priority terbaik
                const check = (searchQ) => {
                    const isExact     = lower === searchQ;
                    const isPrefix    = lower.startsWith(searchQ);
                    const isSubstring = lower.includes(searchQ);
                    // Cek tiap kata dalam query
                    const words = searchQ.split(/\s+/);
                    const allWordsMatch = words.every(w => lower.includes(w));
                    const anyWordMatch  = words.some(w => lower.includes(w));
                    const dist = levenshtein(searchQ, lower.substring(0, searchQ.length + 3));
                    const priority = isExact ? 0 : isPrefix ? 1 : isSubstring ? 2
                                   : allWordsMatch ? 2 : anyWordMatch ? 3 : 4;
                    return { priority, dist };
                };

                const s1 = check(q);
                const s2 = q !== raw ? check(raw) : { priority: 99, dist: 99 };
                const best = s1.priority <= s2.priority ? s1 : s2;
                return { name, ...best };
            });

            const results = scored
                .filter(s => s.priority < 4 || s.dist <= 3)
                .sort((a, b) => a.priority - b.priority || a.dist - b.dist)
                .slice(0, 10)
                .map(s => s.name);

            res.json({ success: true, query: raw, expanded: q !== raw ? q : undefined, data: results });
        }
    );
});

app.listen(PORT, () => {
    console.log(`PIHPS Scraper Service running on port ${PORT}`);
    console.log(`  GET  /api/commodities          — daftar semua komoditas`);
    console.log(`  GET  /api/commodities/search   — close search (e.g. ?q=bawang)`);
    console.log(`  POST /api/scrape-range         — scrape historical data`);
});
